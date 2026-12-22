import uuid
from dataclasses import dataclass
from datetime import date, datetime
from typing import Annotated, Any
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy import func, or_, select

from app.core.errors import invalid, not_found
from app.db.base import AnySelect
from app.db.session import FactoryDep, ReadSession
from app.modules.audit import service as audit
from app.modules.audit.models import AuditEvent
from app.modules.auth.deps import AuditReader, SettingsDep
from app.modules.movements.models import Movement, MovementItem
from app.shared.csvexport import csv_response
from app.shared.schemas import ApiModel, like
from app.shared.timeutil import day_range, format_local

router = APIRouter(prefix="/audit", tags=["Bitácora"])
OUTCOMES = {"SUCCESS": "Éxito", "DENIED": "Denegado", "FAILED": "Rechazado"}


class AuditRow(ApiModel):
    id: int
    occurred_at: datetime
    actor_id: uuid.UUID | None
    actor_name: str | None
    actor_role: str | None
    action: str
    action_label: str
    entity_type: str
    entity_id: uuid.UUID | None
    movement_id: uuid.UUID | None
    folio: str | None
    outcome: str
    message: str | None


class AuditDetail(AuditRow):
    request_id: str | None
    source: str
    before_data: dict[str, Any] | None
    after_data: dict[str, Any] | None
    metadata: dict[str, Any] | None


class AuditPage(ApiModel):
    items: list[AuditRow]
    next_cursor: int | None


class ActionOption(ApiModel):
    value: str
    label: str


@dataclass
class AuditFilters:
    actor_id: uuid.UUID | None = None
    action: Annotated[str | None, Query(max_length=40)] = None
    entity_type: Annotated[str | None, Query(max_length=40)] = None
    outcome: Annotated[str | None, Query(pattern="^(SUCCESS|DENIED|FAILED)$")] = None
    q: Annotated[str | None, Query(max_length=80)] = None
    date_from: date | None = None
    date_to: date | None = None


Filters = Annotated[AuditFilters, Depends()]


def _query(f: AuditFilters, tz: ZoneInfo) -> AnySelect:
    query = select(AuditEvent, Movement.folio).outerjoin(Movement, Movement.id == AuditEvent.movement_id)
    lower, upper = day_range(f.date_from, f.date_to, tz)
    if lower:
        query = query.where(AuditEvent.occurred_at >= lower)
    if upper:
        query = query.where(AuditEvent.occurred_at < upper)
    if f.actor_id:
        query = query.where(AuditEvent.actor_id == f.actor_id)
    if f.action:
        query = query.where(AuditEvent.action == f.action)
    if f.entity_type:
        query = query.where(AuditEvent.entity_type == f.entity_type)
    if f.outcome:
        query = query.where(AuditEvent.outcome == f.outcome)
    if f.q:
        serial = f.q.strip().upper()
        query = query.where(
            or_(
                Movement.folio.ilike(like(f.q)),
                AuditEvent.message.ilike(like(f.q)),
                AuditEvent.movement_id.in_(
                    select(MovementItem.movement_id).where(MovementItem.serial_number_snapshot == serial)
                ),
                AuditEvent.extra["serials"].contains([serial]),
            )
        )
    return query


def _row(event: AuditEvent, folio: str | None) -> dict[str, Any]:
    return {
        "id": event.id,
        "occurred_at": event.occurred_at,
        "actor_id": event.actor_id,
        "actor_name": event.actor_name_snapshot,
        "actor_role": event.actor_role_snapshot,
        "action": event.action,
        "action_label": audit.ACTION_LABELS.get(event.action, event.action),
        "entity_type": event.entity_type,
        "entity_id": event.entity_id,
        "movement_id": event.movement_id,
        "folio": folio,
        "outcome": event.outcome,
        "message": event.message,
    }


@router.get("/actions")
def list_actions(_: AuditReader) -> list[ActionOption]:
    return [ActionOption(value=k, label=v) for k, v in audit.ACTION_LABELS.items()]


@router.get("/events")
def list_events(
    _: AuditReader,
    session: ReadSession,
    filters: Filters,
    settings: SettingsDep,
    cursor: Annotated[int | None, Query(ge=1)] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
) -> AuditPage:
    """Cursor por id: los eventos nuevos no desplazan las páginas ya vistas."""
    query = _query(filters, settings.tz)
    if cursor:
        query = query.where(AuditEvent.id < cursor)
    rows = session.execute(query.order_by(AuditEvent.id.desc()).limit(limit + 1)).all()
    items = [AuditRow(**_row(e, folio)) for e, folio in rows[:limit]]
    return AuditPage(items=items, next_cursor=items[-1].id if len(rows) > limit else None)


@router.get("/events/{event_id}")
def get_event(event_id: int, _: AuditReader, session: ReadSession) -> AuditDetail:
    row = session.execute(
        select(AuditEvent, Movement.folio)
        .outerjoin(Movement, Movement.id == AuditEvent.movement_id)
        .where(AuditEvent.id == event_id)
    ).one_or_none()
    if row is None:
        raise not_found("El evento")
    event, folio = row
    return AuditDetail(
        **_row(event, folio),
        request_id=event.request_id,
        source=event.source,
        before_data=event.before_data,
        after_data=event.after_data,
        metadata=event.extra,
    )


@router.get("/export")
def export_events(
    actor: AuditReader, factory: FactoryDep, filters: Filters, settings: SettingsDep
) -> Response:
    with factory() as session, session.begin():
        query = _query(filters, settings.tz)
        total = session.scalar(select(func.count()).select_from(query.subquery())) or 0
        if total > settings.max_export_rows:
            raise invalid(
                "EXPORT_TOO_LARGE",
                f"Son {total} eventos; el máximo es {settings.max_export_rows}. Acota el rango.",
            )
        rows = session.execute(query.order_by(AuditEvent.id.desc())).all()
        audit.record(
            session,
            actor,
            "AUDIT_EXPORTED",
            "report",
            extra={"rows": total},
            message=f"Exportó {total} eventos",
        )
    return csv_response(
        "bitacora.csv",
        [
            "Evento",
            "Fecha y hora",
            "Responsable",
            "Rol",
            "Acción",
            "Folio",
            "Resultado",
            "Resumen",
            "Solicitud",
        ],
        (
            [
                e.id,
                format_local(e.occurred_at, settings.tz),
                e.actor_name_snapshot or "Sistema",
                e.actor_role_snapshot,
                audit.ACTION_LABELS.get(e.action, e.action),
                folio,
                OUTCOMES[e.outcome],
                e.message,
                e.request_id,
            ]
            for e, folio in rows
        ),
    )
