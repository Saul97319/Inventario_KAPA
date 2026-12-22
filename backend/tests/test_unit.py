import json
from datetime import UTC, date, datetime
from pathlib import Path
from zoneinfo import ZoneInfo

import pytest

from app.core.config import Settings
from app.modules.auth.actor import ROLE_PERMISSIONS, Permission
from app.modules.catalog.queries import availability
from app.modules.movements.service import ALLOWED_FROM
from app.shared.barcode import BarcodeError, normalize_code, parse_raw
from app.shared.csvexport import safe_cell
from app.shared.timeutil import day_range, format_local

CASES = json.loads(
    (Path(__file__).parents[2] / "docs/contracts/barcode-cases.json").read_text(encoding="utf-8")
)
MX = ZoneInfo("America/Mexico_City")


@pytest.mark.parametrize("case", CASES["raw"], ids=lambda c: repr(c["input"])[:24])
def test_raw_codes(case: dict[str, str]) -> None:  # CA-006, CA-007, CA-009
    if case.get("error"):
        with pytest.raises(BarcodeError):
            parse_raw(case["input"])
    else:
        parsed = parse_raw(case["input"])
        assert (parsed.kind, parsed.value, parsed.raw) == (case["kind"], case["value"], case["input"])


@pytest.mark.parametrize("case", CASES["manual"], ids=lambda c: repr(c["input"])[:24])
def test_manual_codes(case: dict[str, str]) -> None:  # CA-008
    if case.get("error"):
        with pytest.raises(BarcodeError):
            normalize_code(case["input"])
    else:
        assert normalize_code(case["input"]) == case["value"]


def test_csv_formula_neutralized() -> None:  # CA-036
    for bad in ("=1+1", "+1", "-1", "@SUM(A1)", "\t=1", " =1", "\r=1"):
        assert safe_cell(bad).startswith("'")
    assert safe_cell("CAB0001") == "CAB0001"
    assert safe_cell(-3) == "-3"
    assert safe_cell(None) == ""


def test_local_day_boundaries() -> None:
    lower, upper = day_range(date(2026, 12, 21), date(2026, 12, 21), MX)
    assert lower == datetime(2026, 12, 21, 6, tzinfo=UTC)
    assert upper == datetime(2026, 12, 22, 6, tzinfo=UTC)
    assert format_local(datetime(2026, 12, 21, 16, 32, 18, tzinfo=UTC), MX) == "21/12/2026 10:32:18"


@pytest.mark.parametrize(
    ("available", "minimum", "expected"),
    [(0, 0, "OUT"), (0, 5, "OUT"), (5, 5, "LOW"), (6, 5, "IN_STOCK"), (1, 0, "IN_STOCK")],
)
def test_availability(available: int, minimum: int, expected: str) -> None:  # CA-030
    assert availability(available, minimum) == expected


def test_permission_matrix() -> None:
    assert ROLE_PERMISSIONS["VIEWER"] == {Permission.READ}
    assert ROLE_PERMISSIONS["TECHNICIAN"] == {Permission.READ, Permission.MOVE, Permission.EXPORT}
    assert ROLE_PERMISSIONS["ADMIN"] == set(Permission)


def test_written_off_is_terminal() -> None:
    assert not any("WRITTEN_OFF" in states for states in ALLOWED_FROM.values())


def test_production_requires_tls() -> None:
    base = {
        "app_env": "production",
        "supabase_url": "https://x.supabase.co",
        "supabase_publishable_key": "k",
        "app_base_url": "https://inv.example",
        "allowed_origins": "https://inv.example",
    }
    with pytest.raises(ValueError, match="sslmode") as caught:
        Settings(database_url="postgresql://u:secreto@h/db", **base)  # type: ignore[arg-type]
    assert "secreto" not in str(caught.value)
    assert Settings(database_url="postgresql://u:p@h/db?sslmode=verify-full", **base)  # type: ignore[arg-type]
