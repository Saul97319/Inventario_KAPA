import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import BigInteger, CheckConstraint, ForeignKey, Identity, Index, String, func
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class AuditEvent(Base):
    __tablename__ = "audit_events"
    __table_args__ = (
        CheckConstraint("outcome IN ('SUCCESS','DENIED','FAILED')", name="outcome"),
        CheckConstraint("source IN ('WEB','API','SYSTEM')", name="source"),
        Index("ix_audit_events_occurred", "occurred_at", "id"),
        Index("ix_audit_events_actor", "actor_id", "id"),
        Index("ix_audit_events_action", "action", "id"),
        Index("ix_audit_events_entity", "entity_type", "entity_id"),
        Index("ix_audit_events_movement_id", "movement_id"),
    )
    id: Mapped[int] = mapped_column(BigInteger, Identity(always=True), primary_key=True)
    occurred_at: Mapped[datetime] = mapped_column(server_default=func.clock_timestamp())
    actor_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("profiles.id"))
    actor_name_snapshot: Mapped[str | None] = mapped_column(String(120))
    actor_role_snapshot: Mapped[str | None] = mapped_column(String(20))
    action: Mapped[str] = mapped_column(String(40))
    entity_type: Mapped[str] = mapped_column(String(40))
    entity_id: Mapped[uuid.UUID | None]
    movement_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("movements.id"))
    outcome: Mapped[str] = mapped_column(String(10))
    request_id: Mapped[str | None] = mapped_column(String(64))
    source: Mapped[str] = mapped_column(String(10))
    before_data: Mapped[dict[str, Any] | None] = mapped_column(JSONB(none_as_null=True))
    after_data: Mapped[dict[str, Any] | None] = mapped_column(JSONB(none_as_null=True))
    # "metadata" es un nombre reservado en SQLAlchemy.
    extra: Mapped[dict[str, Any] | None] = mapped_column("metadata", JSONB(none_as_null=True))
    message: Mapped[str | None] = mapped_column(String(500))
    # Evita duplicar AUTH_LOGIN_SUCCESS por sesión.
    dedupe_key: Mapped[str | None] = mapped_column(String(64), unique=True)
