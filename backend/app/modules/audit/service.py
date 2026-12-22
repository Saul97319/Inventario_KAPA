import logging
import uuid
from typing import Any, Literal

from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.core.context import request_id_var
from app.db.session import SessionFactory
from app.modules.audit.models import AuditEvent
from app.modules.auth.actor import Actor

log = logging.getLogger("app.audit")

ACTION_LABELS: dict[str, str] = {
    "AUTH_LOGIN_SUCCESS": "Inicio de sesión",
    "AUTH_LOGOUT": "Cierre de sesión",
    "ACCESS_DENIED": "Acceso denegado",
    "USER_INVITED": "Usuario invitado",
    "ROLE_CHANGED": "Cambio de rol",
    "USER_ACTIVATED": "Usuario activado",
    "USER_DEACTIVATED": "Usuario desactivado",
    "CATALOG_CREATED": "Alta en catálogo",
    "CATALOG_UPDATED": "Edición de catálogo",
    "CATALOG_DEACTIVATED": "Desactivación en catálogo",
    "COMPATIBILITY_CHANGED": "Cambio de compatibilidad",
    "IMAGE_CHANGED": "Cambio de imagen",
    "LOCATION_CREATED": "Alta de ubicación",
    "LOCATION_UPDATED": "Edición de ubicación",
    "LOCATION_DEACTIVATED": "Desactivación de ubicación",
    "OPENING_CONFIRMED": "Conteo inicial registrado",
    "RECEIPT_CONFIRMED": "Entrada registrada",
    "ISSUE_CONFIRMED": "Salida registrada",
    "RETURN_CONFIRMED": "Devolución registrada",
    "QUARANTINE_CONFIRMED": "Cuarentena registrada",
    "RELEASE_CONFIRMED": "Liberación registrada",
    "WRITE_OFF_CONFIRMED": "Baja registrada",
    "MOVEMENT_REVERSED": "Movimiento revertido",
    "MOVEMENT_REJECTED": "Movimiento rechazado",
    "REPORT_EXPORTED": "Reporte exportado",
    "AUDIT_EXPORTED": "Bitácora exportada",
}

Outcome = Literal["SUCCESS", "DENIED", "FAILED"]


def _values(
    actor: Actor | None,
    action: str,
    entity_type: str,
    *,
    entity_id: uuid.UUID | None = None,
    movement_id: uuid.UUID | None = None,
    outcome: Outcome = "SUCCESS",
    before: dict[str, Any] | None = None,
    after: dict[str, Any] | None = None,
    extra: dict[str, Any] | None = None,
    message: str | None = None,
    dedupe_key: str | None = None,
) -> dict[str, Any]:
    if action not in ACTION_LABELS:
        raise ValueError(f"Acción de auditoría desconocida: {action}")
    return {
        "actor_id": actor.id if actor else None,
        "actor_name_snapshot": actor.name if actor else None,
        "actor_role_snapshot": actor.role if actor else None,
        "action": action,
        "entity_type": entity_type,
        "entity_id": entity_id,
        "movement_id": movement_id,
        "outcome": outcome,
        "request_id": request_id_var.get(),
        "source": "WEB" if actor else "SYSTEM",
        "before_data": before,
        "after_data": after,
        "extra": extra,
        "message": message[:500] if message else None,
        "dedupe_key": dedupe_key,
    }


def record(session: Session, actor: Actor | None, action: str, entity_type: str, **kwargs: Any) -> None:
    """Añade el evento a la transacción en curso: si no se puede guardar, la operación se revierte."""
    session.add(AuditEvent(**_values(actor, action, entity_type, **kwargs)))
    session.flush()


def record_once(session: Session, actor: Actor, action: str, dedupe_key: str, **kwargs: Any) -> None:
    values = _values(actor, action, "session", dedupe_key=dedupe_key, **kwargs)
    session.execute(insert(AuditEvent).values(**values).on_conflict_do_nothing(index_elements=["dedupe_key"]))


def record_separately(
    factory: SessionFactory, actor: Actor | None, action: str, entity: str, **kw: Any
) -> None:
    """Para rechazos y denegaciones, después del rollback. No debe ocultar el error original."""
    try:
        with factory() as session, session.begin():
            record(session, actor, action, entity, **kw)
    except Exception as exc:
        log.error("audit_write_failed", extra={"error_type": type(exc).__name__, "detail": action})


def diff(before: dict[str, Any], after: dict[str, Any]) -> tuple[dict[str, Any], dict[str, Any]]:
    keys = [k for k in after if before.get(k) != after[k]]
    return {k: before.get(k) for k in keys}, {k: after[k] for k in keys}
