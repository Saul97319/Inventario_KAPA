import uuid
from dataclasses import dataclass
from datetime import datetime
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.errors import invalid, not_found
from app.db.base import AnySelect
from app.db.session import ReadSession
from app.modules.auth.deps import Reader
from app.modules.catalog import queries as catalog
from app.modules.catalog.models import Consumable, ConsumableType
from app.modules.catalog.queries import ConsumableOut
from app.modules.catalog.router import Store, TypeCode
from app.modules.catalog.storage import ImageStore
from app.modules.inventory.models import ConsumableUnit, UnitState
from app.modules.locations.router import LocationOut, location_paths
from app.modules.movements.models import MovementType
from app.modules.movements.queries import unit_history
from app.modules.users.models import Profile
from app.shared.barcode import BarcodeError, CodeKind, normalize_code, parse_raw
from app.shared.schemas import ApiInput, ApiModel, Page, Paging, like

router = APIRouter(tags=["Inventario"])


class UnitOut(ApiModel):
    id: uuid.UUID
    serial_number: str
    state: UnitState
    location: LocationOut | None
    received_at: datetime
    consumable_id: uuid.UUID
    part_number: str
    consumable_name: str
    type_code: str
    type_name: str


class UnitEvent(ApiModel):
    movement_id: uuid.UUID
    folio: str
    movement_type: MovementType
    occurred_at: datetime
    actor_name: str
    from_state: UnitState | None
    to_state: UnitState
    from_location: LocationOut | None
    to_location: LocationOut | None
    reason: str | None


class UnitDetail(ApiModel):
    id: uuid.UUID
    serial_number: str
    state: UnitState
    location: LocationOut | None
    received_at: datetime
    created_by_name: str
    capture_method: str
    consumable: ConsumableOut
    events: list[UnitEvent]


class TypeStock(ApiModel):
    type_code: str
    type_name: str
    available: int


class InventorySummary(ApiModel):
    by_type: list[TypeStock]
    by_state: dict[UnitState, int]
    low_references: int
    out_references: int


@dataclass
class UnitFilters:
    q: Annotated[str | None, Query(max_length=80)] = None
    state: UnitState | None = None
    consumable_id: uuid.UUID | None = None
    location_id: uuid.UUID | None = None
    type_code: TypeCode | None = None
    printer_model_id: Annotated[list[uuid.UUID] | None, Query(max_length=50)] = None


def unit_query(f: UnitFilters) -> AnySelect:
    query = (
        select(ConsumableUnit, Consumable, ConsumableType)
        .join(Consumable, Consumable.id == ConsumableUnit.consumable_id)
        .join(ConsumableType, ConsumableType.id == Consumable.type_id)
    )
    if f.q:
        term = like(f.q)
        query = query.where(
            ConsumableUnit.serial_number.ilike(term)
            | Consumable.part_number.ilike(term)
            | Consumable.name.ilike(term)
        )
    if f.state:
        query = query.where(ConsumableUnit.state == f.state)
    if f.consumable_id:
        query = query.where(ConsumableUnit.consumable_id == f.consumable_id)
    if f.location_id:
        query = query.where(ConsumableUnit.current_location_id == f.location_id)
    if f.type_code:
        query = query.where(ConsumableType.code == f.type_code)
    if f.printer_model_id:
        query = query.where(ConsumableUnit.consumable_id.in_(catalog.compatible_with(f.printer_model_id)))
    return query


def inventory_summary(session: Session) -> InventorySummary:
    by_type = session.execute(
        select(
            ConsumableType.code,
            ConsumableType.display_name,
            func.count(ConsumableUnit.id).filter(ConsumableUnit.state == "AVAILABLE"),
        )
        .outerjoin(Consumable, Consumable.type_id == ConsumableType.id)
        .outerjoin(ConsumableUnit, ConsumableUnit.consumable_id == Consumable.id)
        .where(ConsumableType.is_active)
        .group_by(ConsumableType.id)
        .order_by(ConsumableType.code.desc())
    )
    states = dict(
        session.execute(select(ConsumableUnit.state, func.count()).group_by(ConsumableUnit.state)).all()
    )

    def count(status: Literal["LOW", "OUT"]) -> int:
        query, _ = catalog.consumable_query(stock_status=status, is_active=True)
        return session.scalar(select(func.count()).select_from(query.subquery())) or 0

    return InventorySummary(
        by_type=[TypeStock(type_code=c, type_name=n, available=a) for c, n, a in by_type],
        by_state={s: states.get(s, 0) for s in UnitState},
        low_references=count("LOW"),
        out_references=count("OUT"),
    )


def unit_detail(session: Session, store: ImageStore, unit: ConsumableUnit | None) -> UnitDetail:
    if unit is None:
        raise not_found("La unidad", "UNIT_NOT_FOUND")
    places = location_paths(session)

    def place(location_id: uuid.UUID | None) -> LocationOut | None:
        return places.get(location_id) if location_id else None

    return UnitDetail(
        id=unit.id,
        serial_number=unit.serial_number,
        state=UnitState(unit.state),
        location=place(unit.current_location_id),
        received_at=unit.received_at,
        created_by_name=session.scalar(select(Profile.display_name).where(Profile.id == unit.created_by))
        or "",
        capture_method=unit.capture_method,
        consumable=catalog.get_consumable(session, store, unit.consumable_id),
        events=[
            UnitEvent(
                movement_id=m.id,
                folio=m.folio,
                movement_type=MovementType(m.movement_type),
                occurred_at=m.occurred_at,
                actor_name=m.actor_name_snapshot,
                from_state=UnitState(i.from_state) if i.from_state else None,
                to_state=UnitState(i.to_state),
                from_location=place(i.from_location_id),
                to_location=place(i.to_location_id),
                reason=m.reason,
            )
            for m, i in unit_history(session, unit.id)
        ],
    )


def _by_serial(session: Session, serial: str) -> ConsumableUnit | None:
    return session.scalar(select(ConsumableUnit).where(ConsumableUnit.serial_number == serial))


@router.get("/inventory/summary")
def summary(_: Reader, session: ReadSession) -> InventorySummary:
    return inventory_summary(session)


@router.get("/inventory/units")
def list_units(
    _: Reader, session: ReadSession, filters: Annotated[UnitFilters, Depends()], paging: Paging
) -> Page[UnitOut]:
    query = unit_query(filters)
    total = session.scalar(
        select(func.count()).select_from(query.with_only_columns(ConsumableUnit.id).subquery())
    )
    rows = session.execute(
        query.order_by(ConsumableUnit.received_at.desc(), ConsumableUnit.serial_number)
        .offset(paging.offset)
        .limit(paging.page_size)
    ).all()
    places = location_paths(session)
    items = [
        UnitOut(
            id=u.id,
            serial_number=u.serial_number,
            state=u.state,
            location=places.get(u.current_location_id),
            received_at=u.received_at,
            consumable_id=c.id,
            part_number=c.part_number,
            consumable_name=c.name,
            type_code=t.code,
            type_name=t.display_name,
        )
        for u, c, t in rows
    ]
    return Page(items=items, total=total or 0, page=paging.page, page_size=paging.page_size)


@router.get("/inventory/units/by-serial/{serial}")
def unit_by_serial(serial: str, _: Reader, session: ReadSession, store: Store) -> UnitDetail:
    try:
        value = normalize_code(serial)
    except BarcodeError as exc:
        raise invalid("INVALID_BARCODE", str(exc), "serial") from None
    return unit_detail(session, store, _by_serial(session, value))


@router.get("/inventory/units/{unit_id}")
def get_unit(unit_id: uuid.UUID, _: Reader, session: ReadSession, store: Store) -> UnitDetail:
    return unit_detail(session, store, session.get(ConsumableUnit, unit_id))


class ResolveIn(ApiInput):
    code: Annotated[str, Query(max_length=80)]
    mode: Literal["RAW", "PART", "SERIAL"]


class ResolveOut(ApiModel):
    kind: CodeKind
    value: str
    consumable: ConsumableOut | None = None
    unit: UnitDetail | None = None


@router.post("/barcodes/resolve", tags=["Escáner"])
def resolve(body: ResolveIn, _: Reader, session: ReadSession, store: Store) -> ResolveOut:
    """Consulta de solo lectura. Un código no registrado devuelve `null`, nunca datos supuestos."""
    try:
        if body.mode == "RAW":
            parsed = parse_raw(body.code)
            kind, value = parsed.kind, parsed.value
        else:
            kind, value = CodeKind(body.mode), normalize_code(body.code)
    except BarcodeError as exc:
        raise invalid("INVALID_BARCODE", str(exc), "code") from None
    if kind is CodeKind.PART:
        return ResolveOut(
            kind=kind, value=value, consumable=catalog.find_by_part_number(session, store, value)
        )
    unit = _by_serial(session, value)
    return ResolveOut(kind=kind, value=value, unit=unit_detail(session, store, unit) if unit else None)
