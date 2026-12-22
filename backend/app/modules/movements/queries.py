import uuid
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date
from typing import Annotated, Any
from zoneinfo import ZoneInfo

from fastapi import Depends, Query
from sqlalchemy import and_, case, exists, func, or_, select
from sqlalchemy.orm import Session, aliased

from app.core.errors import not_found
from app.db.base import AnySelect
from app.modules.catalog.models import Consumable, ConsumableType, PrinterModel
from app.modules.catalog.queries import PrinterModelRef
from app.modules.inventory.models import ConsumableUnit
from app.modules.locations.models import Location
from app.modules.locations.router import LocationOut, location_paths
from app.modules.movements.models import Movement, MovementItem, MovementType
from app.modules.movements.schemas import (
    MovementDetail,
    MovementItemOut,
    MovementRef,
    MovementSummary,
    PartQuantity,
)
from app.shared.schemas import PageParams, like
from app.shared.timeutil import day_range


@dataclass
class MovementFilters:
    movement_type: Annotated[list[MovementType] | None, Query(max_length=8)] = None
    actor_id: uuid.UUID | None = None
    type_code: Annotated[str | None, Query(max_length=30)] = None
    consumable_id: uuid.UUID | None = None
    location_id: uuid.UUID | None = None
    q: Annotated[str | None, Query(max_length=80)] = None
    date_from: date | None = None
    date_to: date | None = None


Filters = Annotated[MovementFilters, Depends()]


def reversed_clause() -> Any:
    other = aliased(Movement)
    return exists().where(other.reversal_of_id == Movement.id)


def stock_effect() -> Any:
    """Efecto real sobre disponibles, calculado por la transición de cada unidad."""
    gained = case((MovementItem.to_state == "AVAILABLE", 1), else_=0)
    lost = case((MovementItem.from_state == "AVAILABLE", 1), else_=0)
    return func.coalesce(func.sum(gained - lost), 0)


def apply_filters(query: AnySelect, f: MovementFilters, tz: ZoneInfo) -> AnySelect:
    lower, upper = day_range(f.date_from, f.date_to, tz)
    if f.movement_type:
        query = query.where(Movement.movement_type.in_(f.movement_type))
    if f.actor_id:
        query = query.where(Movement.actor_id == f.actor_id)
    if lower:
        query = query.where(Movement.occurred_at >= lower)
    if upper:
        query = query.where(Movement.occurred_at < upper)
    if f.location_id:
        # Incluye pisos y áreas contenidos en el edificio elegido.
        tree = select(Location.id).where(Location.id == f.location_id).cte("tree", recursive=True)
        tree = tree.union_all(select(Location.id).join(tree, Location.parent_id == tree.c.id))
        ids = select(tree.c.id)
        query = query.where(
            or_(Movement.source_location_id.in_(ids), Movement.destination_location_id.in_(ids))
        )
    if f.type_code or f.consumable_id:
        items = (
            select(MovementItem.movement_id)
            .join(ConsumableUnit, ConsumableUnit.id == MovementItem.unit_id)
            .join(Consumable, Consumable.id == ConsumableUnit.consumable_id)
        )
        if f.type_code:
            items = items.join(ConsumableType, ConsumableType.id == Consumable.type_id).where(
                ConsumableType.code == f.type_code
            )
        if f.consumable_id:
            items = items.where(Consumable.id == f.consumable_id)
        query = query.where(Movement.id.in_(items))
    if f.q:
        term = like(f.q)
        # Serie y parte de una unidad con historial son inmutables: basta buscar en unidades, no en detalles.
        found_units = (
            select(ConsumableUnit.id)
            .join(Consumable, Consumable.id == ConsumableUnit.consumable_id)
            .where(or_(ConsumableUnit.serial_number.ilike(term), Consumable.part_number.ilike(term)))
        )
        by_code = select(MovementItem.movement_id).where(MovementItem.unit_id.in_(found_units))
        query = query.where(
            or_(
                Movement.folio.ilike(term),
                Movement.ticket_reference.ilike(term),
                Movement.delivery_reference.ilike(term),
                Movement.id.in_(by_code),
            )
        )
    return query


def _totals(session: Session, ids: Sequence[uuid.UUID]) -> dict[uuid.UUID, tuple[int, int]]:
    rows = session.execute(
        select(MovementItem.movement_id, func.count(), stock_effect())
        .where(MovementItem.movement_id.in_(ids))
        .group_by(MovementItem.movement_id)
    )
    return {m: (int(n), int(effect)) for m, n, effect in rows}


def _summary_fields(
    m: Movement, is_reversed: bool, totals: tuple[int, int], places: dict[uuid.UUID, LocationOut]
) -> dict[str, Any]:
    return {
        "id": m.id,
        "folio": m.folio,
        "movement_type": m.movement_type,
        "occurred_at": m.occurred_at,
        "actor_id": m.actor_id,
        "actor_name": m.actor_name_snapshot,
        "source": places.get(m.source_location_id) if m.source_location_id else None,
        "destination": places.get(m.destination_location_id) if m.destination_location_id else None,
        "quantity": totals[0],
        "stock_effect": totals[1],
        "ticket_reference": m.ticket_reference,
        "delivery_reference": m.delivery_reference,
        "reason": m.reason,
        "is_reversed": is_reversed,
    }


def summaries(session: Session, query: AnySelect) -> list[MovementSummary]:
    rows = session.execute(query).all()
    totals = _totals(session, [m.id for m, _ in rows])
    places = location_paths(session)
    return [MovementSummary(**_summary_fields(m, rev, totals[m.id], places)) for m, rev in rows]


def list_movements(
    session: Session, filters: MovementFilters, paging: PageParams, tz: ZoneInfo
) -> tuple[list[MovementSummary], int]:
    base = apply_filters(select(Movement, reversed_clause().label("is_reversed")), filters, tz)
    count = apply_filters(select(func.count()).select_from(Movement), filters, tz)
    ordered = base.order_by(Movement.occurred_at.desc(), Movement.folio_number.desc())
    items = summaries(session, ordered.offset(paging.offset).limit(paging.page_size))
    return items, session.scalar(count) or 0


def get_movement(session: Session, movement_id: uuid.UUID) -> MovementDetail:
    movement = session.get(Movement, movement_id)
    if movement is None:
        raise not_found("El movimiento", "MOVEMENT_NOT_FOUND")
    rows = session.execute(
        select(MovementItem, Consumable.id, Consumable.name, ConsumableType.code, ConsumableType.display_name)
        .join(ConsumableUnit, ConsumableUnit.id == MovementItem.unit_id)
        .join(Consumable, Consumable.id == ConsumableUnit.consumable_id)
        .join(ConsumableType, ConsumableType.id == Consumable.type_id)
        .where(MovementItem.movement_id == movement_id)
        .order_by(MovementItem.part_number_snapshot, MovementItem.serial_number_snapshot)
    ).all()
    places = location_paths(session)
    items = [
        MovementItemOut(
            unit_id=i.unit_id,
            consumable_id=cid,
            consumable_name=name,
            type_code=code,
            type_name=label,
            part_number=i.part_number_snapshot,
            serial_number=i.serial_number_snapshot,
            from_state=i.from_state,
            to_state=i.to_state,
            from_location=places.get(i.from_location_id) if i.from_location_id else None,
            to_location=places.get(i.to_location_id) if i.to_location_id else None,
            capture_method=i.capture_method,
        )
        for i, cid, name, code, label in rows
    ]
    parts: dict[str, PartQuantity] = {}
    for item in items:
        entry = parts.setdefault(
            item.part_number,
            PartQuantity(part_number=item.part_number, name=item.consumable_name, quantity=0),
        )
        entry.quantity += 1
    original = session.get(Movement, movement.reversal_of_id) if movement.reversal_of_id else None
    reversal = session.scalar(select(Movement).where(Movement.reversal_of_id == movement.id))
    model = (
        session.get(PrinterModel, movement.target_printer_model_id)
        if movement.target_printer_model_id
        else None
    )
    totals = _totals(session, [movement.id])[movement.id]
    return MovementDetail(
        **_summary_fields(movement, reversal is not None, totals, places),
        notes=movement.notes,
        target_printer_model=PrinterModelRef.model_validate(model) if model else None,
        reversal_of=MovementRef.model_validate(original) if original else None,
        reversed_by=MovementRef.model_validate(reversal) if reversal else None,
        by_part=list(parts.values()),
        items=items,
    )


def unit_history(session: Session, unit_id: uuid.UUID) -> list[tuple[Movement, MovementItem]]:
    rows = session.execute(
        select(Movement, MovementItem)
        .join(MovementItem, and_(MovementItem.movement_id == Movement.id, MovementItem.unit_id == unit_id))
        .order_by(Movement.folio_number.desc())
        .limit(500)
    )
    return [(m, i) for m, i in rows]
