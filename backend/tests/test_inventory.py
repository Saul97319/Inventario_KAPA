import uuid
from typing import Any

import pytest

from app.modules.audit import service as audit


def test_receipt_is_atomic_and_audited(w: Any) -> None:  # CA-013, CA-028
    response = w.tech.post("/movements/receipts", w.receipt_body(["CAB1", "CAB2", "cab3"]))
    data = w.ok(response)
    assert data["folio"] == "MOV-000001"
    assert (data["quantity"], data["stock_effect"], data["actor_name"]) == (3, 3, "Técnico A")
    assert {i["serial_number"] for i in data["items"]} == {"CAB1", "CAB2", "CAB3"}
    assert w.available() == 3
    assert w.count("movements") == 1
    assert w.count("movement_items") == 3
    assert w.count("audit_events", f"action='RECEIPT_CONFIRMED' AND actor_id='{w.tech.id}'") == 1


def test_both_types_share_the_flow(w: Any) -> None:  # CA-012
    units = w.receive("DRUM1", "DRUM2", product=w.drum)
    w.ok(w.tech.post("/movements/issues", w.issue_body({"DRUM1": units["DRUM1"]})))
    assert w.available(w.drum) == 1
    assert w.available(w.toner) == 0


@pytest.mark.parametrize("field", ["actor_id", "created_at", "stock", "occurred_at"])
def test_forged_fields_are_rejected(w: Any, field: str) -> None:  # CA-028
    body = {**w.receipt_body(["A1"]), field: str(w.admin.id)}
    assert w.tech.post("/movements/receipts", body).status_code == 422
    assert w.count("movements") == 0


def test_duplicate_serial_rejects_whole_batch(w: Any) -> None:  # CA-014
    w.receive("DUP1")
    response = w.tech.post("/movements/receipts", w.receipt_body(["NEW1", "DUP1"]))
    assert response.status_code == 409
    assert response.json()["code"] == "SERIAL_ALREADY_EXISTS"
    assert response.json()["details"]["serials"] == ["DUP1"]
    repeated = w.tech.post("/movements/receipts", w.receipt_body(["NEW2", "new2"]))
    assert repeated.json()["code"] == "DUPLICATE_SERIAL_IN_BATCH"
    assert w.available() == 1
    assert w.count("movements") == 1
    assert w.count("audit_events", "action='MOVEMENT_REJECTED' AND outcome='FAILED'") == 2


def test_raw_scan_must_match(w: Any) -> None:
    body = w.receipt_body(["CAB1"])
    item = body["items"][0]
    item.update(capture_method="CAMERA", raw_part="PTESTT1", raw_serial="SCAB1")
    w.ok(w.tech.post("/movements/receipts", body))
    row = w.db.execute("SELECT serial_raw, part_raw FROM consumable_units").fetchone()
    assert row == ("SCAB1", "PTESTT1")
    for raw in ("PCAB2", "SCAB9", "XCAB2", None):  # P en paso S, otra serie, desconocido, ausente
        item.update(serial_number="CAB2", raw_serial=raw)
        response = w.tech.post("/movements/receipts", body)
        assert (response.status_code, response.json()["code"]) == (422, "INVALID_BARCODE")
    item.update(raw_serial="SCAB2", raw_part="POTRO")
    assert w.tech.post("/movements/receipts", body).status_code == 422
    assert w.available() == 1


def test_issue_moves_stock(w: Any) -> None:  # CA-016, CA-031
    units = w.receive("U1", "U2")
    data = w.ok(w.tech_b.post("/movements/issues", w.issue_body({"U1": units["U1"]}, ticket_reference="T-9")))
    assert (data["stock_effect"], data["destination"]["code"], data["source"]["code"]) == (-1, "X1", "ALM")
    assert w.available() == 1
    unit = w.unit("U1")
    assert unit["state"] == "ISSUED"
    assert [e["movement_type"] for e in unit["events"]] == ["ISSUE", "RECEIPT"]
    assert [e["actor_name"] for e in unit["events"]] == ["Técnico B", "Técnico A"]


def test_issue_rejects_unknown_or_unavailable(w: Any) -> None:  # CA-017
    units = w.receive("U1")
    w.ok(w.tech.post("/movements/issues", w.issue_body(units)))
    again = w.tech.post("/movements/issues", w.issue_body(units, w.x2))
    assert (again.status_code, again.json()["code"]) == (409, "UNIT_NOT_AVAILABLE")
    assert "MOV-000002" in again.json()["message"]
    unknown = w.tech.post("/movements/issues", w.issue_body({"NOPE": str(uuid.uuid4())}))
    assert (unknown.status_code, unknown.json()["code"]) == (404, "UNIT_NOT_FOUND")
    mismatch = w.tech.post("/movements/issues", w.issue_body({"OTHER": units["U1"]}))
    assert mismatch.json()["code"] == "SERIAL_MISMATCH"
    assert w.available() == 0


def test_issue_destination_and_reason_rules(w: Any) -> None:
    units = w.receive("U1")
    to_warehouse = w.tech.post("/movements/issues", w.issue_body(units, w.warehouse))
    assert to_warehouse.json()["code"] == "INVALID_LOCATION_TYPE"
    no_reason = w.tech.post("/movements/issues", {**w.issue_body(units), "reason": " "})
    assert no_reason.json()["code"] == "REASON_REQUIRED"
    to_building = {**w.receipt_body(["U2"]), "destination_location_id": w.x1}
    assert w.tech.post("/movements/receipts", to_building).json()["code"] == "INVALID_LOCATION_TYPE"
    assert w.available() == 1


def test_simultaneous_issue_has_one_winner(w: Any, parallel: Any) -> None:  # CA-018
    units = w.receive("R1")
    results = parallel(
        lambda: w.tech.post("/movements/issues", w.issue_body(units, w.x1)),
        lambda: w.tech_b.post("/movements/issues", w.issue_body(units, w.x2)),
        lambda: w.admin.post("/movements/issues", w.issue_body(units, w.x2)),
    )
    assert sorted(r.status_code for r in results) == [201, 409, 409]
    assert w.available() == 0
    assert w.count("movements", "movement_type='ISSUE'") == 1


def test_simultaneous_receipt_of_same_serial(w: Any, parallel: Any) -> None:  # CA-019
    for n in range(5):
        shared = [f"S{n}A", f"S{n}B"]
        results = parallel(
            lambda s=shared, n=n: w.tech.post("/movements/receipts", w.receipt_body([*s, f"X{n}"])),
            lambda s=shared, n=n: w.tech_b.post("/movements/receipts", w.receipt_body([f"Y{n}", *s[::-1]])),
        )
        assert sorted(r.status_code for r in results) == [201, 409], [r.text for r in results]
    assert w.available() == 15
    assert w.count("movements") == 5


def test_crossed_batches_do_not_deadlock(w: Any, parallel: Any) -> None:
    units = w.receive(*[f"D{i}" for i in range(20)])
    backwards = dict(reversed(units.items()))
    results = parallel(
        lambda: w.tech.post("/movements/issues", w.issue_body(units)),
        lambda: w.tech_b.post("/movements/issues", w.issue_body(backwards)),
    )
    assert sorted(r.status_code for r in results) == [201, 409]


def test_batch_rolls_back_when_one_unit_is_gone(w: Any) -> None:  # CA-020
    units = w.receive("B1", "B2", "B3", "B4", "B5")
    w.ok(w.tech_b.post("/movements/issues", w.issue_body({"B3": units["B3"]})))
    response = w.tech.post("/movements/issues", w.issue_body(units))
    assert response.status_code == 409
    assert response.json()["details"]["serials"] == ["B3"]
    assert w.available() == 4
    assert w.count("movements") == 2
    assert w.count("movement_items") == 6


def test_idempotent_retry(w: Any) -> None:  # CA-021, CA-022, CA-041
    key = uuid.uuid4()
    first = w.tech.post("/movements/receipts", w.receipt_body(["I1"]), key)
    second = w.tech.post("/movements/receipts", w.receipt_body(["I1"]), key)
    assert (first.status_code, second.status_code) == (201, 200)
    assert first.json() == second.json()
    assert w.tech.get(f"/movements/by-idempotency-key/{key}").json()["folio"] == "MOV-000001"
    assert w.tech_b.get(f"/movements/by-idempotency-key/{key}").status_code == 404
    changed = w.tech.post("/movements/receipts", w.receipt_body(["I2"]), key)
    assert (changed.status_code, changed.json()["code"]) == (409, "IDEMPOTENCY_CONFLICT")
    assert w.available() == 1


def test_failed_request_does_not_consume_key(w: Any) -> None:
    key = uuid.uuid4()
    w.receive("K1")
    assert w.tech.post("/movements/receipts", w.receipt_body(["K1"]), key).status_code == 409
    assert w.tech.post("/movements/receipts", w.receipt_body(["K2"]), key).status_code == 201


def test_simultaneous_retries_share_one_folio(w: Any, parallel: Any) -> None:
    units = w.receive("P1")
    key = uuid.uuid4()
    body = w.issue_body(units)
    results = parallel(*[lambda: w.tech.post("/movements/issues", body, key) for _ in range(4)])
    assert sorted(r.status_code for r in results) == [200, 200, 200, 201]
    assert len({r.json()["folio"] for r in results}) == 1


def test_key_is_mandatory(w: Any) -> None:
    response = w.tech.request("POST", "/movements/receipts", json=w.receipt_body(["Z1"]))
    assert response.status_code == 422


def test_audit_failure_rolls_back(w: Any, monkeypatch: pytest.MonkeyPatch) -> None:  # CA-023
    original = audit._values

    def broken(actor: Any, action: str, *a: Any, **kw: Any) -> Any:
        values = original(actor, action, *a, **kw)
        return {**values, "outcome": "INVALID"} if action == "RECEIPT_CONFIRMED" else values

    monkeypatch.setattr(audit, "_values", broken)
    response = w.tech.post("/movements/receipts", w.receipt_body(["F1"]))
    assert response.status_code >= 400
    assert w.count("consumable_units") == 0
    assert w.count("movements") == 0


def test_return_reuses_the_unit(w: Any) -> None:  # CA-024, CA-025
    units = w.receive("V1", "V2")
    w.ok(w.tech.post("/movements/issues", w.issue_body(units)))
    receipt = w.tech.post("/movements/receipts", w.receipt_body(["V1"]))
    assert "Devolución" in receipt.json()["message"]
    w.ok(w.tech.post("/movements/returns", w.return_body({"V1": units["V1"]})))
    assert w.available() == 1
    assert w.unit("V1")["id"] == units["V1"]
    w.ok(w.tech.post("/movements/returns", w.return_body({"V2": units["V2"]}, "DAMAGED")))
    assert w.unit("V2")["state"] == "QUARANTINED"
    assert w.available() == 1
    assert w.tech.post("/movements/returns", w.return_body({"V1": units["V1"]})).status_code == 409


def test_mixed_source_is_rejected(w: Any) -> None:
    units = w.receive("M1", "M2")
    w.ok(w.tech.post("/movements/issues", w.issue_body({"M1": units["M1"]}, w.x1)))
    w.ok(w.tech.post("/movements/issues", w.issue_body({"M2": units["M2"]}, w.x2)))
    response = w.tech.post("/movements/returns", w.return_body(units))
    assert response.json()["code"] == "MIXED_SOURCE"


def test_quarantine_release_write_off(w: Any) -> None:
    units = w.receive("Q1")
    body = {"items": w.items(units), "reason": "Caja golpeada"}
    assert w.tech.post("/movements/quarantine", body).status_code == 403
    assert w.ok(w.admin.post("/movements/quarantine", body))["stock_effect"] == -1
    assert w.tech.post("/movements/issues", w.issue_body(units)).status_code == 409
    assert w.ok(w.admin.post("/movements/release", body))["stock_effect"] == 1
    assert w.ok(w.admin.post("/movements/write-off", body))["stock_effect"] == -1
    assert w.admin.post("/movements/release", body).status_code == 409
    assert w.admin.post("/movements/write-off", {**body, "reason": ""}).status_code == 422
    assert w.available() == 0
    assert len(w.unit("Q1")["events"]) == 4


def test_reversal(w: Any) -> None:  # CA-026
    units = w.receive("E1", "E2")
    issue = w.ok(w.tech.post("/movements/issues", w.issue_body(units)))
    path = f"/movements/{issue['id']}/reverse"
    assert w.tech.post(path, {"reason": "Error"}).status_code == 403
    assert w.admin.post(path, {"reason": ""}).status_code == 422
    reversal = w.ok(w.admin.post(path, {"reason": "Edificio equivocado"}))
    assert reversal["reversal_of"]["folio"] == issue["folio"]
    assert (reversal["stock_effect"], w.available()) == (2, 2)
    original = w.admin.get(f"/movements/{issue['id']}").json()
    assert original["reversed_by"]["folio"] == reversal["folio"]
    assert original["items"] == issue["items"]
    assert w.admin.post(path, {"reason": "Otra vez"}).json()["code"] == "ALREADY_REVERSED"
    again = w.admin.post(f"/movements/{reversal['id']}/reverse", {"reason": "Deshacer"})
    assert again.json()["code"] == "NOT_REVERSIBLE"


def test_simultaneous_reversals(w: Any, parallel: Any) -> None:
    issue = w.ok(w.tech.post("/movements/issues", w.issue_body(w.receive("E1"))))
    call = lambda: w.admin.post(f"/movements/{issue['id']}/reverse", {"reason": "Error"})
    assert sorted(r.status_code for r in parallel(call, call)) == [201, 409]


def test_reversed_receipt_needs_explicit_release(w: Any) -> None:
    receipt = w.ok(w.tech.post("/movements/receipts", w.receipt_body(["N1"])))
    w.ok(w.admin.post(f"/movements/{receipt['id']}/reverse", {"reason": "Captura errónea"}))
    unit = w.unit("N1")
    assert (unit["state"], w.available()) == ("QUARANTINED", 0)
    w.ok(w.admin.post("/movements/release", {"items": w.items({"N1": unit["id"]}), "reason": "Verificada"}))
    assert w.available() == 1


def test_reversal_after_later_movement(w: Any) -> None:  # CA-027
    receipt = w.ok(w.tech.post("/movements/receipts", w.receipt_body(["L1", "L2"])))
    unit = next(i["unit_id"] for i in receipt["items"] if i["serial_number"] == "L1")
    w.ok(w.tech.post("/movements/issues", w.issue_body({"L1": unit})))
    # Aunque la unidad vuelva al mismo estado y lugar, ya tuvo movimientos posteriores.
    w.ok(w.tech.post("/movements/returns", w.return_body({"L1": unit})))
    response = w.admin.post(f"/movements/{receipt['id']}/reverse", {"reason": "Error"})
    assert response.json()["code"] == "NOT_REVERSIBLE"
    assert "MOV-000003" in response.json()["message"]


def test_incompatible_model(w: Any) -> None:  # CA-043
    units = w.receive("C1")
    bad = w.tech.post("/movements/issues", w.issue_body(units, target_printer_model_id=w.models["MX822"]))
    assert (bad.status_code, bad.json()["code"]) == (422, "INCOMPATIBLE_PRINTER_MODEL")
    assert w.available() == 1
    good = w.tech.post("/movements/issues", w.issue_body(units, target_printer_model_id=w.models["MS632"]))
    assert w.ok(good)["target_printer_model"]["model"] == "MS632"


def test_no_double_count_by_compatibility(w: Any) -> None:  # CA-011, CA-029
    w.receive("G1", "G2")
    both = [w.models["MX632"], w.models["MS632"]]
    page = w.viewer.get("/consumables", printer_model_id=both).json()
    assert (page["total"], page["items"][0]["available"]) == (1, 2)
    assert w.viewer.get("/inventory/units", printer_model_id=both).json()["total"] == 2
    assert [m["model"] for m in page["items"][0]["printer_models"]] == ["MS632", "MX632"]


def test_inactive_product_blocks_receipts_only(w: Any) -> None:
    units = w.receive("H1")
    w.ok(w.admin.patch(f"/consumables/{w.toner}", {"is_active": False}), 200)
    assert w.tech.post("/movements/receipts", w.receipt_body(["H2"])).json()["code"] == "PRODUCT_INACTIVE"
    w.ok(w.tech.post("/movements/issues", w.issue_body(units)))


def test_opening_is_admin_only(w: Any) -> None:
    assert w.tech.post("/movements/opening", w.receipt_body(["O1"])).status_code == 403
    assert w.ok(w.admin.post("/movements/opening", w.receipt_body(["O1"])))["movement_type"] == "OPENING"


def test_batch_limit(w: Any) -> None:
    body = w.receipt_body([f"L{i}" for i in range(101)])
    assert w.tech.post("/movements/receipts", body).json()["code"] == "BATCH_TOO_LARGE"
    assert (
        w.ok(w.tech.post("/movements/receipts", w.receipt_body([f"L{i}" for i in range(100)])))["quantity"]
        == 100
    )


def test_resolve_never_invents(w: Any) -> None:
    w.receive("CAB1")
    call = lambda code, mode: w.viewer.request("POST", "/barcodes/resolve", json={"code": code, "mode": mode})
    assert call("PTESTT1", "RAW").json()["consumable"]["available"] == 1
    assert call("SCAB1", "RAW").json()["unit"]["serial_number"] == "CAB1"
    unknown = call("SNADA", "RAW").json()
    assert (unknown["kind"], unknown["unit"]) == ("SERIAL", None)
    assert call("SCAB1", "SERIAL").json()["unit"] is None  # manual: la S no se retira
    assert call("X9", "RAW").status_code == 422
