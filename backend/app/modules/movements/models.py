import uuid
from datetime import datetime
from enum import StrEnum

from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    Computed,
    ForeignKey,
    Identity,
    Index,
    String,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, UuidPk


class MovementType(StrEnum):
    OPENING = "OPENING"
    RECEIPT = "RECEIPT"
    ISSUE = "ISSUE"
    RETURN = "RETURN"
    QUARANTINE = "QUARANTINE"
    RELEASE = "RELEASE"
    WRITE_OFF = "WRITE_OFF"
    REVERSAL = "REVERSAL"


MOVEMENT_LABELS = {
    "OPENING": "Conteo inicial",
    "RECEIPT": "Entrada",
    "ISSUE": "Salida",
    "RETURN": "Devolución",
    "QUARANTINE": "Cuarentena",
    "RELEASE": "Liberación",
    "WRITE_OFF": "Baja",
    "REVERSAL": "Reversión",
}


class Movement(UuidPk, Base):
    __tablename__ = "movements"
    __table_args__ = (
        CheckConstraint(
            "movement_type IN ('OPENING','RECEIPT','ISSUE','RETURN',"
            "'QUARANTINE','RELEASE','WRITE_OFF','REVERSAL')",
            name="movement_type",
        ),
        CheckConstraint("(movement_type = 'REVERSAL') = (reversal_of_id IS NOT NULL)", name="reversal"),
        CheckConstraint(
            "movement_type NOT IN ('RETURN','QUARANTINE','RELEASE','WRITE_OFF','REVERSAL')"
            " OR btrim(coalesce(reason,'')) <> ''",
            name="reason",
        ),
        UniqueConstraint("actor_id", "idempotency_key", name="uq_movements_idempotency"),
        Index(
            "uq_movements_reversal_of_id",
            "reversal_of_id",
            unique=True,
            postgresql_where=text("reversal_of_id IS NOT NULL"),
        ),
        Index("ix_movements_occurred", "occurred_at", "folio_number"),
        Index("ix_movements_actor", "actor_id", "occurred_at"),
    )
    folio_number: Mapped[int] = mapped_column(BigInteger, Identity(always=True), unique=True)
    folio: Mapped[str] = mapped_column(
        String(30),
        Computed(
            "'MOV-' || lpad(folio_number::text, greatest(6, length(folio_number::text)), '0')", persisted=True
        ),
        unique=True,
    )
    movement_type: Mapped[str] = mapped_column(String(20))
    actor_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("profiles.id"))
    actor_name_snapshot: Mapped[str] = mapped_column(String(120))
    source_location_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("locations.id"))
    destination_location_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("locations.id"))
    target_printer_model_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("printer_models.id"))
    ticket_reference: Mapped[str | None] = mapped_column(String(80))
    delivery_reference: Mapped[str | None] = mapped_column(String(80))
    notes: Mapped[str | None] = mapped_column(String(500))
    reason: Mapped[str | None] = mapped_column(String(500))
    # clock_timestamp: hora real tras obtener los bloqueos, no la de inicio de la transacción.
    occurred_at: Mapped[datetime] = mapped_column(server_default=func.clock_timestamp())
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    reversal_of_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("movements.id"))
    idempotency_key: Mapped[uuid.UUID]
    payload_hash: Mapped[str] = mapped_column(String(64))

    items: Mapped[list["MovementItem"]] = relationship(
        lazy="raise", order_by="MovementItem.serial_number_snapshot"
    )


class MovementItem(UuidPk, Base):
    __tablename__ = "movement_items"
    __table_args__ = (
        UniqueConstraint("movement_id", "unit_id"),
        Index("ix_movement_items_unit_id", "unit_id"),
        Index("ix_movement_items_serial", "serial_number_snapshot"),
    )
    movement_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("movements.id"))
    unit_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("consumable_units.id"))
    from_state: Mapped[str | None] = mapped_column(String(20))
    to_state: Mapped[str] = mapped_column(String(20))
    from_location_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("locations.id"))
    to_location_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("locations.id"))
    part_number_snapshot: Mapped[str] = mapped_column(String(64))
    serial_number_snapshot: Mapped[str] = mapped_column(String(64))
    capture_method: Mapped[str] = mapped_column(String(20))
    raw_code: Mapped[str | None] = mapped_column(String(80))
