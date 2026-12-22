import uuid
from datetime import datetime
from typing import Annotated, Literal

from pydantic import AfterValidator, Field, StringConstraints

from app.modules.catalog.queries import PrinterModelRef
from app.modules.inventory.models import CaptureMethod, UnitState
from app.modules.locations.router import LocationOut
from app.modules.movements.models import MovementType
from app.shared.barcode import normalize_code
from app.shared.schemas import ApiInput, ApiModel, LongText, Reference

Serial = Annotated[str, AfterValidator(normalize_code)]
# El valor bruto se conserva tal como lo entregó el lector.
Raw = Annotated[str, StringConstraints(strip_whitespace=False, max_length=80)]
Reason = Annotated[str, StringConstraints(min_length=3, max_length=500)]


class ReceiptItemIn(ApiInput):
    consumable_id: uuid.UUID
    serial_number: Serial
    capture_method: CaptureMethod
    raw_part: Raw | None = None
    raw_serial: Raw | None = None


class ReceiptIn(ApiInput):
    destination_location_id: uuid.UUID
    items: Annotated[list[ReceiptItemIn], Field(min_length=1)]
    delivery_reference: Reference | None = None
    notes: LongText | None = None
    reason: LongText | None = None


class UnitItemIn(ApiInput):
    unit_id: uuid.UUID
    serial_number: Serial
    capture_method: CaptureMethod
    raw_serial: Raw | None = None


class IssueIn(ApiInput):
    destination_location_id: uuid.UUID
    items: Annotated[list[UnitItemIn], Field(min_length=1)]
    target_printer_model_id: uuid.UUID | None = None
    ticket_reference: Reference | None = None
    delivery_reference: Reference | None = None
    reason: LongText | None = None
    notes: LongText | None = None


class ReturnIn(ApiInput):
    destination_location_id: uuid.UUID
    items: Annotated[list[UnitItemIn], Field(min_length=1)]
    condition: Literal["GOOD", "DAMAGED"]
    reason: Reason
    ticket_reference: Reference | None = None
    notes: LongText | None = None


class AdjustIn(ApiInput):
    items: Annotated[list[UnitItemIn], Field(min_length=1)]
    reason: Reason
    notes: LongText | None = None


class ReverseIn(ApiInput):
    reason: Reason


class MovementRef(ApiModel):
    id: uuid.UUID
    folio: str


class MovementItemOut(ApiModel):
    unit_id: uuid.UUID
    consumable_id: uuid.UUID
    consumable_name: str
    type_code: str
    type_name: str
    part_number: str
    serial_number: str
    from_state: UnitState | None
    to_state: UnitState
    from_location: LocationOut | None
    to_location: LocationOut | None
    capture_method: CaptureMethod


class MovementSummary(ApiModel):
    id: uuid.UUID
    folio: str
    movement_type: MovementType
    occurred_at: datetime
    actor_id: uuid.UUID
    actor_name: str
    source: LocationOut | None
    destination: LocationOut | None
    quantity: int
    stock_effect: int
    ticket_reference: str | None
    delivery_reference: str | None
    reason: str | None
    is_reversed: bool


class PartQuantity(ApiModel):
    part_number: str
    name: str
    quantity: int


class MovementDetail(MovementSummary):
    notes: str | None
    target_printer_model: PrinterModelRef | None
    reversal_of: MovementRef | None
    reversed_by: MovementRef | None
    by_part: list[PartQuantity]
    items: list[MovementItemOut]
