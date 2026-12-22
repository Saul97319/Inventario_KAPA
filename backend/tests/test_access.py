import io
import uuid
from typing import Any

import psycopg
import pytest
from PIL import Image
from sqlalchemy.exc import ProgrammingError

from app.db.session import get_engine
from tests.conftest import DB_NAME, TEST_ADMIN_URL, migrate


def test_every_endpoint_requires_a_session(client: Any) -> None:  # CA-001
    paths = client.get("/api/v1/openapi.json").json()["paths"]
    checked = 0
    for path, methods in paths.items():
        if not path.startswith("/api/v1"):
            continue
        for method in methods:
            response = client.request(method, path.replace("{", "").replace("}", ""))
            assert response.status_code in (401, 429), f"{method} {path}: {response.status_code}"
            checked += 1
    assert checked > 35


ADMIN_ONLY = [
    ("GET", "/users"),
    ("POST", "/users/invite"),
    ("PATCH", "/users/{id}/role"),
    ("PATCH", "/users/{id}/status"),
    ("POST", "/printer-models"),
    ("PATCH", "/printer-models/{id}"),
    ("POST", "/consumables"),
    ("PATCH", "/consumables/{id}"),
    ("POST", "/consumables/{id}/image"),
    ("DELETE", "/consumables/{id}/image"),
    ("POST", "/locations"),
    ("PATCH", "/locations/{id}"),
    ("POST", "/movements/opening"),
    ("POST", "/movements/quarantine"),
    ("POST", "/movements/release"),
    ("POST", "/movements/write-off"),
    ("POST", "/movements/{id}/reverse"),
    ("GET", "/audit/events"),
    ("GET", "/audit/events/1"),
    ("GET", "/audit/actions"),
    ("GET", "/audit/export"),
]
NOT_VIEWER = [
    ("POST", "/movements/receipts"),
    ("POST", "/movements/issues"),
    ("POST", "/movements/returns"),
    ("GET", "/reports/inventory.csv"),
    ("GET", "/reports/movements.csv"),
]


def test_role_matrix(w: Any) -> None:  # CA-002, CA-032, CA-049
    for method, path in ADMIN_ONLY:
        for user in (w.tech, w.viewer):
            response = user.request(method, path.replace("{id}", str(uuid.uuid4())))
            assert response.status_code == 403, f"{method} {path}"
    for method, path in NOT_VIEWER:
        assert w.viewer.request(method, path).status_code == 403, path
    assert w.count("audit_events", "action='ACCESS_DENIED' AND outcome='DENIED'") == 47


def test_technician_cannot_change_role(w: Any) -> None:  # CA-002
    assert w.tech.patch(f"/users/{w.tech.id}/role", {"role": "ADMIN"}).status_code == 403
    assert w.tech.get("/me").json()["role"] == "TECHNICIAN"


def test_unknown_and_inactive_profiles(w: Any) -> None:  # CA-004
    ghost = w.client.get("/api/v1/me", headers={"Authorization": f"Bearer {uuid.uuid4()}"})
    assert (ghost.status_code, ghost.json()["code"]) == (403, "PROFILE_NOT_AUTHORIZED")
    assert w.tech.get("/me").status_code == 200
    w.ok(w.admin.patch(f"/users/{w.tech.id}/status", {"is_active": False}), 200)
    assert w.tech.get("/me").json()["code"] == "PROFILE_INACTIVE"
    assert w.tech.post("/movements/receipts", w.receipt_body(["A1"])).status_code == 403


def test_last_admin_is_protected(w: Any, parallel: Any) -> None:  # CA-005
    me = f"/users/{w.admin.id}"
    assert w.admin.patch(f"{me}/role", {"role": "VIEWER"}).json()["code"] == "LAST_ADMIN"
    assert w.admin.patch(f"{me}/status", {"is_active": False}).json()["code"] == "LAST_ADMIN"
    other = w.user("Admin Dos", "ADMIN")
    results = parallel(
        lambda: w.admin.patch(f"/users/{other.id}/role", {"role": "VIEWER"}),
        lambda: other.patch(f"/users/{w.admin.id}/role", {"role": "VIEWER"}),
    )
    assert sorted(r.status_code for r in results) in ([200, 409], [200, 403])
    assert w.count("profiles", "role='ADMIN' AND is_active") == 1


def test_invite(w: Any, auth_admin: Any) -> None:  # CA-003
    body = {"email": "Nuevo@Example.test", "display_name": "Nuevo", "role": "TECHNICIAN"}
    user = w.ok(w.admin.post("/users/invite", body))
    assert user["email"] == "nuevo@example.test"
    assert w.admin.post("/users/invite", body).json()["code"] == "USER_EXISTS"
    assert w.count("audit_events", "action='USER_INVITED'") == 1


def test_login_and_logout_are_recorded_once(w: Any) -> None:
    for _ in range(3):
        w.tech.get("/me")
    assert w.count("audit_events", "action='AUTH_LOGIN_SUCCESS'") == 1
    assert w.tech.request("POST", "/me/logout").status_code == 204
    assert w.count("audit_events", "action='AUTH_LOGOUT'") == 1


def test_runtime_role_cannot_tamper(w: Any) -> None:  # CA-034
    w.receive("T1")
    forbidden = [
        "UPDATE inventory_app.audit_events SET message = 'x'",
        "DELETE FROM inventory_app.audit_events",
        "TRUNCATE inventory_app.audit_events",
        "UPDATE inventory_app.movements SET notes = 'x'",
        "DELETE FROM inventory_app.movements",
        "UPDATE inventory_app.movement_items SET to_state = 'ISSUED'",
        "UPDATE inventory_app.consumable_units SET serial_number = 'OTRA'",
        "DELETE FROM inventory_app.consumable_units",
        "DELETE FROM inventory_app.profiles",
        "CREATE TABLE inventory_app.x (id int)",
    ]
    for statement in forbidden:
        with get_engine().connect() as conn, pytest.raises(ProgrammingError) as caught:
            conn.exec_driver_sql(statement)
        assert caught.value.orig.sqlstate == "42501", statement  # type: ignore[union-attr]


def test_public_roles_have_no_access(admin_db: Any) -> None:  # CA-047 (nivel SQL)
    for role in ("anon", "authenticated"):
        with psycopg.connect(TEST_ADMIN_URL) as conn, pytest.raises(psycopg.errors.InsufficientPrivilege):
            conn.execute(f"SET ROLE {role}")
            conn.execute("SELECT * FROM inventory_app.profiles")


def test_migrations_round_trip(admin_db: Any) -> None:  # CA-050
    name = f"{DB_NAME}_mig"
    url = TEST_ADMIN_URL.rsplit("/", 1)[0] + f"/{name}"
    admin_db.execute(f"DROP DATABASE IF EXISTS {name}")
    admin_db.execute(f"CREATE DATABASE {name}")
    try:
        migrate(url, "upgrade", "head")
        migrate(url, "check")  # los modelos y las migraciones coinciden
        migrate(url, "downgrade", "base")
        migrate(url, "upgrade", "head")
        with psycopg.connect(url) as conn:
            rows = conn.execute("SELECT code FROM inventory_app.consumable_types ORDER BY 1").fetchall()
        assert rows == [("IMAGING_UNIT",), ("TONER",)]
    finally:
        admin_db.execute(f"DROP DATABASE IF EXISTS {name} WITH (FORCE)")


# --- Catálogo y ubicaciones -------------------------------------------------------------------------


def test_catalog_changes_are_audited(w: Any) -> None:  # CA-046
    w.ok(w.admin.patch(f"/consumables/{w.toner}", {"minimum_stock": 7, "name": "Ficticio TESTT1"}), 200)
    row = w.db.execute(
        "SELECT before_data, after_data, actor_id FROM audit_events WHERE action='CATALOG_UPDATED'"
    ).fetchone()
    assert row == ({"minimum_stock": 2}, {"minimum_stock": 7}, w.admin.id)
    w.ok(w.admin.patch(f"/consumables/{w.toner}", {"printer_model_ids": [w.models["MX822"]]}), 200)
    row = w.db.execute(
        "SELECT before_data, after_data FROM audit_events WHERE action='COMPATIBILITY_CHANGED'"
    ).fetchone()
    assert row == ({"printer_models": ["MS632", "MX632"]}, {"printer_models": ["MX822"]})


def test_part_number_rules(w: Any) -> None:
    duplicate = {"type_code": "TONER", "part_number": " testt1 ", "name": "Otro", "brand": "LEXMARK"}
    assert w.admin.post("/consumables", duplicate).json()["code"] == "PART_NUMBER_EXISTS"
    w.ok(w.admin.patch(f"/consumables/{w.toner}", {"part_number": "TESTT9"}), 200)
    w.receive("P1")
    assert (
        w.admin.patch(f"/consumables/{w.toner}", {"part_number": "TESTT8"}).json()["code"]
        == "PART_NUMBER_IN_USE"
    )
    assert w.admin.patch(f"/consumables/{w.toner}", {"name": None}).status_code == 422


def test_location_rules(w: Any) -> None:
    floor = w.location("X1-P1", "FLOOR", w.x1)
    area = w.location("X1-P1-LAB", "AREA", floor)
    paths = {x["id"]: x["path"] for x in w.viewer.get("/locations").json()}
    assert paths[area] == "Lugar X1 / Lugar X1-P1 / Lugar X1-P1-LAB"
    for kind, parent in (("FLOOR", None), ("FLOOR", w.warehouse), ("BUILDING", w.x1), ("AREA", area)):
        body = {"code": "BAD", "name": "Mala", "type": kind, "parent_id": parent}
        assert w.admin.post("/locations", body).json()["code"] == "INVALID_PARENT"
    assert w.admin.patch(f"/locations/{w.x1}", {"is_active": False}).json()["code"] == "LOCATION_HAS_CHILDREN"
    w.receive("U1")
    assert (
        w.admin.patch(f"/locations/{w.warehouse}", {"is_active": False}).json()["code"]
        == "LOCATION_HAS_STOCK"
    )
    w.ok(w.admin.patch(f"/locations/{w.x2}", {"is_active": False}), 200)
    body = w.issue_body({"U1": w.unit("U1")["id"]}, w.x2)
    assert w.tech.post("/movements/issues", body).json()["code"] == "LOCATION_NOT_AVAILABLE"
    # Una salida al área aparece al filtrar por el edificio.
    w.ok(w.tech.post("/movements/issues", w.issue_body({"U1": w.unit("U1")["id"]}, area)))
    assert w.viewer.get("/movements", location_id=w.x1).json()["total"] == 1


def _image(fmt: str, size: tuple[int, int] = (40, 30)) -> bytes:
    out = io.BytesIO()
    Image.new("RGB", size, "navy").save(out, fmt)
    return out.getvalue()


def test_images(w: Any, store: Any) -> None:  # CA-035
    path = f"/consumables/{w.toner}/image"
    send = lambda data, name="a.png": w.admin.request("POST", path, files={"file": (name, data, "image/png")})
    svg = b"<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>"
    for bad in (svg, b"no es imagen", _image("GIF"), _image("PNG")[:60], b""):
        assert send(bad).json()["code"] == "INVALID_IMAGE"
    assert send(b"\x89PNG" + b"0" * (5 * 1024 * 1024)).status_code == 413
    assert store.objects == {}
    first = send(_image("PNG"))
    assert first.json()["image_url"].startswith("https://signed.invalid/")
    assert send(_image("JPEG"), "../../x.jpg").status_code == 200
    assert len(store.objects) == 1
    assert next(iter(store.objects.values()))[8:12] == b"WEBP"
    assert w.admin.request("DELETE", path).json()["image_url"] is None
    assert store.objects == {}
    assert w.count("audit_events", "action='IMAGE_CHANGED'") == 3


# --- Consultas, bitácora y reportes -----------------------------------------------------------------


def test_filters_and_low_stock(w: Any) -> None:  # CA-030
    w.receive("F1", "F2", "F3")
    low = lambda status: [
        c["part_number"] for c in w.viewer.get("/consumables", availability=status).json()["items"]
    ]
    assert (low("IN_STOCK"), low("LOW"), low("OUT")) == (["TESTT1"], [], ["TESTD1"])
    w.ok(w.tech.post("/movements/issues", w.issue_body({"F1": w.unit("F1")["id"]})))
    assert low("LOW") == ["TESTT1"]
    assert w.viewer.get("/consumables", q="f2").json()["total"] == 1
    assert w.viewer.get("/consumables", q="%").json()["total"] == 0
    assert w.viewer.get("/consumables", q="' OR 1=1 --").json()["total"] == 0
    assert w.viewer.get("/inventory/units", state="ISSUED").json()["items"][0]["serial_number"] == "F1"


def test_dashboard(w: Any) -> None:  # CA-045
    empty = w.viewer.get("/reports/dashboard").json()
    assert [t["available"] for t in empty["inventory"]["by_type"]] == [0, 0]
    assert (empty["received"]["units"], len(empty["series"]), empty["recent"]) == (0, 30, [])
    units = w.receive("D1", "D2", "D3")
    w.ok(w.tech.post("/movements/issues", w.issue_body({"D1": units["D1"]})))
    mistake = w.ok(w.tech.post("/movements/issues", w.issue_body({"D2": units["D2"]})))
    w.ok(w.admin.post(f"/movements/{mistake['id']}/reverse", {"reason": "Error"}))
    data = w.viewer.get("/reports/dashboard").json()
    assert data["received"] == {"units": 3, "movements": 1}
    assert data["issued"] == {"units": 1, "movements": 1}  # la salida revertida no cuenta
    assert sum(p["received"] for p in data["series"]) == 3
    assert data["low_stock"][0]["part_number"] in ("TESTT1", "TESTD1")
    weekly = w.viewer.get("/reports/dashboard", date_from="2026-01-01", date_to="2026-12-31").json()
    assert weekly["granularity"] == "week"
    assert w.viewer.get("/reports/dashboard", date_from="2026-02-01", date_to="2026-01-01").status_code == 422


def test_movement_filters_and_csv(w: Any) -> None:  # CA-036
    units = w.receive("C1", "C2")
    w.ok(w.tech_b.post("/movements/issues", {**w.issue_body(units), "reason": "=HYPERLINK(1)"}))
    find = lambda **p: w.viewer.get("/movements", **p).json()["total"]
    assert find(actor_id=str(w.tech_b.id)) == 1
    assert find(q="c1") == 2
    assert find(q="MOV-000002") == 1
    assert find(type_code="IMAGING_UNIT") == 0
    assert find(movement_type="ISSUE") == 1
    assert find(date_to="2000-01-01") == 0
    csv = w.tech.get("/reports/movements.csv", movement_type="ISSUE")
    text = csv.content.decode("utf-8-sig")
    assert csv.content.startswith(b"\xef\xbb\xbf")
    assert text.count("\r\n") == 3
    assert "'=HYPERLINK(1)" in text
    assert "Lugar X1" in text
    assert "TESTT1" in w.tech.get("/reports/inventory.csv").text
    assert w.count("audit_events", "action='REPORT_EXPORTED'") == 2


def test_audit_log(w: Any) -> None:  # CA-033
    units = w.receive("Z1", "Z2")
    w.ok(w.tech_b.post("/movements/issues", w.issue_body(units)))
    w.tech.post("/movements/issues", w.issue_body(units))
    get = lambda **p: w.admin.get("/audit/events", **p).json()
    mine = get(actor_id=str(w.tech_b.id))["items"]
    assert [e["action"] for e in mine] == ["ISSUE_CONFIRMED"]
    assert mine[0]["message"] == "Salida: 2 × Tóner → Lugar X1"
    assert len(get(q="z1")["items"]) == 3
    assert [e["outcome"] for e in get(outcome="FAILED")["items"]] == ["FAILED"]
    assert get(date_to="2000-01-01")["items"] == []
    seen, cursor = [], None
    while True:
        page = get(limit=4, **({"cursor": cursor} if cursor else {}))
        seen += [e["id"] for e in page["items"]]
        w.viewer.get("/me")  # un evento nuevo no altera las páginas siguientes
        cursor = page["next_cursor"]
        if not cursor:
            break
    assert len(seen) == len(set(seen)) and seen == sorted(seen, reverse=True)
    detail = w.admin.get(f"/audit/events/{mine[0]['id']}").json()
    assert {u["serial_number"] for u in detail["after_data"]["units"]} == {"Z1", "Z2"}
    assert "Salida registrada" in w.admin.get("/audit/export").text
    assert w.count("audit_events", "action='AUDIT_EXPORTED'") == 1


def test_errors_have_no_internals(w: Any) -> None:
    response = w.tech.get("/movements/not-a-uuid")
    assert response.status_code == 422
    assert set(response.json()) == {"code", "message", "field_errors", "request_id"}
    assert response.headers["x-request-id"] == response.json()["request_id"]
    big = w.tech.post("/movements/receipts", {"notes": "x" * 1_100_000})
    assert big.status_code == 413


def test_cors_is_exact(client: Any) -> None:
    ask = lambda origin: client.options(
        "/api/v1/me", headers={"Origin": origin, "Access-Control-Request-Method": "GET"}
    ).headers.get("access-control-allow-origin")
    assert ask("http://localhost:5173") == "http://localhost:5173"
    assert ask("https://evil.example") is None
