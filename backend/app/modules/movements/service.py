"""Motor de inventario. Es el único código que cambia el estado de una unidad.

Orden de bloqueo fijo para todas las operaciones: clave de idempotencia → perfil → ubicaciones →
referencias → unidades (por UUID).
"""

import hashlib
import json
import uuid
from collections import Counter
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import distinct_on
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.errors import AppError, conflict, integrity_to_app_error, invalid, not_found
from app.db.session import SessionFactory, run_transaction
from app.modules.audit import service as audit
from app.modules.auth.actor import Actor, Permission
from app.modules.catalog.models import Consumable, ConsumableCompatibility, ConsumableType, PrinterModel
from app.modules.inventory.models import CaptureMethod, ConsumableUnit, UnitState
from app.modules.locations.models import Location, LocationType
from app.modules.movements.models import MOVEMENT_LABELS, Movement, MovementItem, MovementType
from app.modules.movements.schemas import (
    AdjustIn,
    IssueIn,
    ReceiptIn,
    ReceiptItemIn,
    ReturnIn,
    ReverseIn,
    UnitItemIn,
)
from app.modules.users.models import Profile
from app.shared.barcode import BarcodeError, CodeKind, parse_raw
from app.shared.schemas import ApiInput

STATE_LABELS = {
    "AVAILABLE": "disponible",
    "ISSUED": "entregada",
    "QUARANTINED": "en cuarentena",
    "WRITTEN_OFF": "dada de baja",
}
ALLOWED_FROM: dict[MovementType, frozenset[UnitState]] = {
    MovementType.ISSUE: frozenset({UnitState.AVAILABLE}),
    MovementType.RETURN: frozenset({UnitState.ISSUED}),
    MovementType.QUARANTINE: frozenset({UnitState.AVAILABLE}),
    MovementType.RELEASE: frozenset({UnitState.QUARANTINED}),
    MovementType.WRITE_OFF: frozenset({UnitState.AVAILABLE, UnitState.QUARANTINED}),
}
_DESTINATIONS = frozenset({LocationType.BUILDING, LocationType.FLOOR, LocationType.AREA})
_WAREHOUSE = frozenset({LocationType.WAREHOUSE})


@dataclass(frozen=True)
class Context:
    session: Session
    actor: Actor
    key: uuid.UUID
    digest: str
    settings: Settings


@dataclass
class Change:
    unit: ConsumableUnit
    from_state: str | None
    from_location_id: uuid.UUID | None
    to_state: str
    to_location_id: uuid.UUID | None
    capture_method: str
    raw_code: str | None = None


@dataclass(frozen=True)
class Result:
    movement_id: uuid.UUID
    created: bool


def _digest(kind: MovementType, payload: ApiInput, target: uuid.UUID | None) -> str:
    body = {"type": kind, "target": str(target) if target else None, "body": payload.model_dump(mode="json")}
    return hashlib.sha256(json.dumps(body, sort_keys=True).encode()).hexdigest()


def _execute(
    factory: SessionFactory,
    settings: Settings,
    actor: Actor,
    permission: Permission,
    key: uuid.UUID,
    kind: MovementType,
    payload: ApiInput,
    handler: Callable[[Context], Movement],
    target: uuid.UUID | None = None,
) -> Result:
    digest = _digest(kind, payload, target)

    def work(session: Session) -> Result:
        session.execute(select(func.pg_advisory_xact_lock(func.hashtextextended(f"{actor.id}:{key}", 0))))
        existing = session.scalar(
            select(Movement).where(Movement.actor_id == actor.id, Movement.idempotency_key == key)
        )
        if existing:
            if existing.payload_hash != digest:
                raise conflict("IDEMPOTENCY_CONFLICT", "Esta confirmación ya se usó con otros datos.")
            return Result(existing.id, created=False)
        profile = session.get(Profile, actor.id, with_for_update={"read": True})
        if profile is None or not profile.is_active:
            raise AppError(403, "PROFILE_INACTIVE", "Tu cuenta está desactivada.")
        current = Actor(profile.id, profile.display_name, profile.role)
        if not current.can(permission):
            raise AppError(403, "FORBIDDEN", "No tienes permiso para realizar esta acción.")
        items: Sequence[Any] = getattr(payload, "items", ())
        if len(items) > settings.max_batch_size:
            raise invalid(
                "BATCH_TOO_LARGE",
                f"El máximo por movimiento es de {settings.max_batch_size} unidades.",
                "items",
            )
        return Result(handler(Context(session, current, key, digest, settings)).id, created=True)

    try:
        try:
            return run_transaction(factory, work)
        except IntegrityError as exc:
            raise integrity_to_app_error(exc) from None
    except AppError as exc:
        audit.record_separately(
            factory,
            actor,
            "MOVEMENT_REJECTED",
            "movement",
            entity_id=target,
            outcome="DENIED" if exc.status == 403 else "FAILED",
            extra={
                "movement_type": kind,
                "code": exc.code,
                "quantity": len(getattr(payload, "items", ())),
                "serials": [i.serial_number for i in getattr(payload, "items", ())][
                    : settings.max_batch_size
                ],
            },
            message=f"{MOVEMENT_LABELS[kind]} rechazada: {exc.message}",
        )
        raise


# --- Validación y bloqueo ---------------------------------------------------------------------------


def _check_raw(raw: str | None, kind: CodeKind, expected: str, method: CaptureMethod) -> None:
    if raw is None:
        if kind is CodeKind.SERIAL and method is CaptureMethod.CAMERA:
            raise invalid("INVALID_BARCODE", "La captura por cámara requiere el código leído.")
        return
    try:
        parsed = parse_raw(raw)
    except BarcodeError as exc:
        raise invalid("INVALID_BARCODE", str(exc)) from None
    if parsed.kind is not kind or parsed.value != expected:
        raise invalid("INVALID_BARCODE", f"El código leído no coincide con {expected}.")


def _lock_location(session: Session, location_id: uuid.UUID, allowed: frozenset[LocationType]) -> Location:
    row = session.get(Location, location_id, with_for_update={"read": True})
    if row is None or not row.is_active:
        raise invalid(
            "LOCATION_NOT_AVAILABLE", "La ubicación no existe o está inactiva.", "destination_location_id"
        )
    if row.type not in allowed:
        expected = "un almacén" if allowed == _WAREHOUSE else "un edificio, piso o área"
        raise invalid(
            "INVALID_LOCATION_TYPE", f"La ubicación debe ser {expected}.", "destination_location_id"
        )
    return row


def _repeated(values: Sequence[Any]) -> list[Any]:
    return [v for v, n in Counter(values).items() if n > 1]


def _lock_units(session: Session, items: Sequence[UnitItemIn]) -> list[ConsumableUnit]:
    if dup := _repeated([i.unit_id for i in items]):
        serials = [i.serial_number for i in items if i.unit_id in dup]
        raise invalid(
            "DUPLICATE_UNIT_IN_BATCH", "Hay unidades repetidas en la lista.", serials=sorted(set(serials))
        )
    rows = session.scalars(
        select(ConsumableUnit)
        .where(ConsumableUnit.id.in_([i.unit_id for i in items]))
        .order_by(ConsumableUnit.id)
        .with_for_update()
        .execution_options(populate_existing=True)
    ).all()
    by_id = {u.id: u for u in rows}
    for item in items:
        unit = by_id.get(item.unit_id)
        if unit is None:
            raise AppError(
                404,
                "UNIT_NOT_FOUND",
                f"La serie {item.serial_number} no está registrada.",
                details={"serials": [item.serial_number]},
            )
        if unit.serial_number != item.serial_number:
            raise invalid(
                "SERIAL_MISMATCH",
                f"La serie {item.serial_number} no corresponde a la unidad indicada.",
                serials=[item.serial_number],
            )
        _check_raw(item.raw_serial, CodeKind.SERIAL, item.serial_number, item.capture_method)
    return [by_id[i.unit_id] for i in items]


def _last_folios(session: Session, unit_ids: Sequence[uuid.UUID]) -> dict[uuid.UUID, tuple[uuid.UUID, str]]:
    rows = session.execute(
        select(MovementItem.unit_id, Movement.id, Movement.folio)
        .join(Movement, Movement.id == MovementItem.movement_id)
        .where(MovementItem.unit_id.in_(unit_ids))
        .ext(distinct_on(MovementItem.unit_id))
        .order_by(MovementItem.unit_id, Movement.folio_number.desc())
    ).all()
    return {unit: (movement, folio) for unit, movement, folio in rows}


def _require_states(session: Session, units: Sequence[ConsumableUnit], kind: MovementType) -> None:
    bad = [u for u in units if u.state not in ALLOWED_FROM[kind]]
    if not bad:
        return
    last = _last_folios(session, [u.id for u in bad])
    first = bad[0]
    folio = last.get(first.id, (None, "—"))[1]
    raise conflict(
        "UNIT_NOT_AVAILABLE" if kind is MovementType.ISSUE else "INVALID_UNIT_STATE",
        f"La serie {first.serial_number} está {STATE_LABELS[first.state]} (último movimiento: {folio})."
        + (f" Hay {len(bad) - 1} más con conflicto." if len(bad) > 1 else ""),
        serials=[u.serial_number for u in bad],
        units=[
            {
                "serial_number": u.serial_number,
                "state": u.state,
                "last_folio": last.get(u.id, (None, None))[1],
            }
            for u in bad
        ],
    )


def _single_source(units: Sequence[ConsumableUnit]) -> uuid.UUID | None:
    sources = {u.current_location_id for u in units}
    if len(sources) > 1:
        raise invalid(
            "MIXED_SOURCE",
            "Las unidades están en ubicaciones distintas. Registra un movimiento por ubicación.",
        )
    return next(iter(sources))


# --- Escritura --------------------------------------------------------------------------------------


def _summary(session: Session, changes: Sequence[Change]) -> tuple[dict[uuid.UUID, str], str]:
    ids = {c.unit.consumable_id for c in changes}
    rows = session.execute(
        select(Consumable.id, Consumable.part_number, ConsumableType.display_name)
        .join(ConsumableType, ConsumableType.id == Consumable.type_id)
        .where(Consumable.id.in_(ids))
    ).all()
    parts = {i: part for i, part, _ in rows}
    names = {i: name for i, _, name in rows}
    totals = Counter(names[c.unit.consumable_id] for c in changes)
    return parts, ", ".join(f"{n} × {name}" for name, n in sorted(totals.items()))


def _commit(ctx: Context, kind: MovementType, changes: Sequence[Change], **header: Any) -> Movement:
    session = ctx.session
    movement = Movement(
        movement_type=kind,
        actor_id=ctx.actor.id,
        actor_name_snapshot=ctx.actor.name,
        idempotency_key=ctx.key,
        payload_hash=ctx.digest,
        **{k: (v or None) for k, v in header.items()},
    )
    session.add(movement)
    for change in changes:
        change.unit.state = change.to_state
        change.unit.current_location_id = change.to_location_id
    session.flush()
    parts, description = _summary(session, changes)
    session.add_all(
        MovementItem(
            movement_id=movement.id,
            unit_id=c.unit.id,
            from_state=c.from_state,
            to_state=c.to_state,
            from_location_id=c.from_location_id,
            to_location_id=c.to_location_id,
            part_number_snapshot=parts[c.unit.consumable_id],
            serial_number_snapshot=c.unit.serial_number,
            capture_method=c.capture_method,
            raw_code=c.raw_code,
        )
        for c in changes
    )
    names = dict(
        session.execute(
            select(Location.id, Location.name).where(
                Location.id.in_(
                    [i for i in (movement.source_location_id, movement.destination_location_id) if i]
                )
            )
        ).all()
    )
    destination = names.get(movement.destination_location_id) if movement.destination_location_id else None
    session.refresh(movement, ["folio", "folio_number", "occurred_at"])
    audit.record(
        session,
        ctx.actor,
        "MOVEMENT_REVERSED" if kind is MovementType.REVERSAL else f"{kind.value}_CONFIRMED",
        "movement",
        entity_id=movement.id,
        movement_id=movement.id,
        after={
            "folio": movement.folio,
            "quantity": len(changes),
            "source": names.get(movement.source_location_id) if movement.source_location_id else None,
            "destination": destination,
            "reason": movement.reason,
            "units": [
                {
                    "serial_number": c.unit.serial_number,
                    "part_number": parts[c.unit.consumable_id],
                    "from_state": c.from_state,
                    "to_state": c.to_state,
                }
                for c in changes
            ],
        },
        message=f"{MOVEMENT_LABELS[kind]}: {description}" + (f" → {destination}" if destination else ""),
    )
    return movement


# --- Operaciones ------------------------------------------------------------------------------------


def _receive(ctx: Context, kind: MovementType, data: ReceiptIn) -> Movement:
    session = ctx.session
    location = _lock_location(session, data.destination_location_id, _WAREHOUSE)
    if dup := _repeated([i.serial_number for i in data.items]):
        raise invalid(
            "DUPLICATE_SERIAL_IN_BATCH", f"La serie {dup[0]} está repetida en la lista.", serials=sorted(dup)
        )
    ids = {i.consumable_id for i in data.items}
    products = {
        c.id: c
        for c in session.scalars(
            select(Consumable)
            .where(Consumable.id.in_(ids))
            .order_by(Consumable.id)
            .with_for_update(read=True)
            .execution_options(populate_existing=True)
        )
    }
    for item in data.items:
        product = products.get(item.consumable_id)
        if product is None:
            raise not_found("La referencia", "PRODUCT_NOT_FOUND")
        if not product.is_active:
            raise conflict(
                "PRODUCT_INACTIVE",
                f"La referencia {product.part_number} está desactivada y no admite entradas.",
                serials=[item.serial_number],
            )
        _check_raw(item.raw_part, CodeKind.PART, product.part_number, item.capture_method)
        _check_raw(item.raw_serial, CodeKind.SERIAL, item.serial_number, item.capture_method)
    existing = session.scalars(
        select(ConsumableUnit).where(ConsumableUnit.serial_number.in_([i.serial_number for i in data.items]))
    ).all()
    if existing:
        first = existing[0]
        hint = " Usa Devolución para reingresarla." if first.state == UnitState.ISSUED else ""
        raise conflict(
            "SERIAL_ALREADY_EXISTS",
            f"La serie {first.serial_number} ya está registrada ({STATE_LABELS[first.state]}).{hint}",
            serials=sorted(u.serial_number for u in existing),
        )
    # Orden fijo de inserción: dos lotes con series en común no se interbloquean.
    ordered: list[ReceiptItemIn] = sorted(data.items, key=lambda i: i.serial_number)
    units = [
        ConsumableUnit(
            consumable_id=i.consumable_id,
            serial_number=i.serial_number,
            serial_raw=i.raw_serial,
            part_raw=i.raw_part,
            capture_method=i.capture_method,
            state=UnitState.AVAILABLE,
            current_location_id=location.id,
            created_by=ctx.actor.id,
        )
        for i in ordered
    ]
    session.add_all(units)
    session.flush()
    changes = [
        Change(u, None, None, UnitState.AVAILABLE, location.id, i.capture_method, i.raw_serial)
        for u, i in zip(units, ordered, strict=True)
    ]
    return _commit(
        ctx,
        kind,
        changes,
        destination_location_id=location.id,
        delivery_reference=data.delivery_reference,
        notes=data.notes,
        reason=data.reason,
    )


def _changes(
    items: Sequence[UnitItemIn], units: Sequence[ConsumableUnit], to_state: UnitState, to: uuid.UUID | None
) -> list[Change]:
    """`to=None` conserva la ubicación actual."""
    return [
        Change(
            u,
            u.state,
            u.current_location_id,
            to_state,
            to or u.current_location_id,
            i.capture_method,
            i.raw_serial,
        )
        for i, u in zip(items, units, strict=True)
    ]


def _issue(ctx: Context, data: IssueIn) -> Movement:
    session = ctx.session
    if ctx.settings.issue_reason_required and len(data.reason or "") < 3:
        raise invalid("REASON_REQUIRED", "Indica el motivo de la entrega.", "reason")
    location = _lock_location(session, data.destination_location_id, _DESTINATIONS)
    units = _lock_units(session, data.items)
    _require_states(session, units, MovementType.ISSUE)
    source = _single_source(units)
    if data.target_printer_model_id:
        model = session.get(PrinterModel, data.target_printer_model_id, with_for_update={"read": True})
        if model is None or not model.is_active:
            raise invalid(
                "INVALID_PRINTER_MODEL", "El modelo no existe o está inactivo.", "target_printer_model_id"
            )
        compatible = set(
            session.scalars(
                select(ConsumableCompatibility.consumable_id).where(
                    ConsumableCompatibility.printer_model_id == model.id
                )
            )
        )
        wrong = [u.serial_number for u in units if u.consumable_id not in compatible]
        if wrong:
            raise invalid(
                "INCOMPATIBLE_PRINTER_MODEL",
                f"La serie {wrong[0]} no es compatible con {model.brand} {model.model}.",
                "target_printer_model_id",
                serials=wrong,
            )
    return _commit(
        ctx,
        MovementType.ISSUE,
        _changes(data.items, units, UnitState.ISSUED, location.id),
        source_location_id=source,
        destination_location_id=location.id,
        target_printer_model_id=data.target_printer_model_id,
        ticket_reference=data.ticket_reference,
        delivery_reference=data.delivery_reference,
        reason=data.reason,
        notes=data.notes,
    )


def _return(ctx: Context, data: ReturnIn) -> Movement:
    location = _lock_location(ctx.session, data.destination_location_id, _WAREHOUSE)
    units = _lock_units(ctx.session, data.items)
    _require_states(ctx.session, units, MovementType.RETURN)
    source = _single_source(units)
    state = UnitState.AVAILABLE if data.condition == "GOOD" else UnitState.QUARANTINED
    return _commit(
        ctx,
        MovementType.RETURN,
        _changes(data.items, units, state, location.id),
        source_location_id=source,
        destination_location_id=location.id,
        ticket_reference=data.ticket_reference,
        reason=data.reason,
        notes=data.notes,
    )


_ADJUST_TO = {
    MovementType.QUARANTINE: UnitState.QUARANTINED,
    MovementType.RELEASE: UnitState.AVAILABLE,
    MovementType.WRITE_OFF: UnitState.WRITTEN_OFF,
}


def _adjust(ctx: Context, kind: MovementType, data: AdjustIn) -> Movement:
    units = _lock_units(ctx.session, data.items)
    _require_states(ctx.session, units, kind)
    source = _single_source(units)
    return _commit(
        ctx,
        kind,
        _changes(data.items, units, _ADJUST_TO[kind], None),
        source_location_id=source,
        destination_location_id=source,
        reason=data.reason,
        notes=data.notes,
    )


def _reverse(ctx: Context, movement_id: uuid.UUID, data: ReverseIn) -> Movement:
    session = ctx.session
    original = session.get(Movement, movement_id)
    if original is None:
        raise not_found("El movimiento", "MOVEMENT_NOT_FOUND")
    if original.movement_type == MovementType.REVERSAL:
        raise conflict(
            "NOT_REVERSIBLE", "Una reversión no puede revertirse. Registra la operación que corresponda."
        )
    items = session.scalars(select(MovementItem).where(MovementItem.movement_id == original.id)).all()
    units = {
        u.id: u
        for u in session.scalars(
            select(ConsumableUnit)
            .where(ConsumableUnit.id.in_([i.unit_id for i in items]))
            .order_by(ConsumableUnit.id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
    }
    # Con las unidades ya bloqueadas, una reversión simultánea se detecta aquí.
    if session.scalar(select(Movement.id).where(Movement.reversal_of_id == original.id)):
        raise conflict("ALREADY_REVERSED", f"El movimiento {original.folio} ya fue revertido.")
    last = _last_folios(session, list(units))
    moved = [
        i
        for i in items
        if last[i.unit_id][0] != original.id
        or units[i.unit_id].state != i.to_state
        or units[i.unit_id].current_location_id != i.to_location_id
    ]
    if moved:
        folio = last[moved[0].unit_id][1]
        raise conflict(
            "NOT_REVERSIBLE",
            f"La serie {moved[0].serial_number_snapshot} tuvo un movimiento posterior ({folio}). "
            "Corrige con una devolución, cuarentena o baja de esa unidad.",
            serials=[i.serial_number_snapshot for i in moved],
        )
    changes = []
    for item in items:
        unit = units[item.unit_id]
        # Una entrada revertida no borra la unidad: queda no disponible hasta que un ADMIN la libere.
        state = item.from_state or UnitState.QUARANTINED
        location = item.from_location_id if item.from_state else item.to_location_id
        changes.append(
            Change(unit, unit.state, unit.current_location_id, state, location, item.capture_method)
        )
    destination = changes[0].to_location_id
    if destination:
        row = session.get(Location, destination, with_for_update={"read": True})
        if row is None or not row.is_active:
            raise conflict(
                "LOCATION_NOT_AVAILABLE", "La ubicación de origen está inactiva. Actívala primero."
            )
    return _commit(
        ctx,
        MovementType.REVERSAL,
        changes,
        source_location_id=changes[0].from_location_id,
        destination_location_id=destination,
        reversal_of_id=original.id,
        reason=data.reason,
    )


class MovementService:
    def __init__(self, factory: SessionFactory, settings: Settings) -> None:
        self._factory = factory
        self._settings = settings

    def _run(
        self,
        actor: Actor,
        permission: Permission,
        key: uuid.UUID,
        kind: MovementType,
        data: ApiInput,
        handler: Callable[[Context], Movement],
        target: uuid.UUID | None = None,
    ) -> Result:
        return _execute(self._factory, self._settings, actor, permission, key, kind, data, handler, target)

    def receipt(self, actor: Actor, key: uuid.UUID, data: ReceiptIn) -> Result:
        kind = MovementType.RECEIPT
        return self._run(actor, Permission.MOVE, key, kind, data, lambda c: _receive(c, kind, data))

    def opening(self, actor: Actor, key: uuid.UUID, data: ReceiptIn) -> Result:
        kind = MovementType.OPENING
        return self._run(actor, Permission.ADJUST, key, kind, data, lambda c: _receive(c, kind, data))

    def issue(self, actor: Actor, key: uuid.UUID, data: IssueIn) -> Result:
        return self._run(actor, Permission.MOVE, key, MovementType.ISSUE, data, lambda c: _issue(c, data))

    def give_back(self, actor: Actor, key: uuid.UUID, data: ReturnIn) -> Result:
        return self._run(actor, Permission.MOVE, key, MovementType.RETURN, data, lambda c: _return(c, data))

    def adjust(self, actor: Actor, key: uuid.UUID, kind: MovementType, data: AdjustIn) -> Result:
        return self._run(actor, Permission.ADJUST, key, kind, data, lambda c: _adjust(c, kind, data))

    def reverse(self, actor: Actor, key: uuid.UUID, movement_id: uuid.UUID, data: ReverseIn) -> Result:
        return self._run(
            actor,
            Permission.ADJUST,
            key,
            MovementType.REVERSAL,
            data,
            lambda c: _reverse(c, movement_id, data),
            movement_id,
        )
