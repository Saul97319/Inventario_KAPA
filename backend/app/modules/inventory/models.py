import uuid
from datetime import datetime
from enum import StrEnum

from sqlalchemy import CheckConstraint, ForeignKey, Index, String, func
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, Timestamps, UuidPk


class UnitState(StrEnum):
    AVAILABLE = "AVAILABLE"
    ISSUED = "ISSUED"
    QUARANTINED = "QUARANTINED"
    WRITTEN_OFF = "WRITTEN_OFF"


class CaptureMethod(StrEnum):
    CAMERA = "CAMERA"
    MANUAL = "MANUAL"
    KEYBOARD = "KEYBOARD"
    IMPORT = "IMPORT"


class ConsumableUnit(UuidPk, Timestamps, Base):
    """Una caja física. Su estado solo cambia desde app.modules.movements.service."""

    __tablename__ = "consumable_units"
    __table_args__ = (
        CheckConstraint("state IN ('AVAILABLE','ISSUED','QUARANTINED','WRITTEN_OFF')", name="state"),
        CheckConstraint("capture_method IN ('CAMERA','MANUAL','KEYBOARD','IMPORT')", name="capture_method"),
        CheckConstraint("state = 'WRITTEN_OFF' OR current_location_id IS NOT NULL", name="location"),
        CheckConstraint("serial_number ~ '^[A-Z0-9]{1,64}$'", name="serial_number"),
        Index("ix_consumable_units_stock", "consumable_id", "state", "current_location_id"),
        Index("ix_consumable_units_current_location_id", "current_location_id"),
    )
    consumable_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("consumables.id"))
    serial_number: Mapped[str] = mapped_column(String(64), unique=True)
    serial_raw: Mapped[str | None] = mapped_column(String(80))
    part_raw: Mapped[str | None] = mapped_column(String(80))
    capture_method: Mapped[str] = mapped_column(String(20))
    state: Mapped[str] = mapped_column(String(20))
    current_location_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("locations.id"))
    received_at: Mapped[datetime] = mapped_column(server_default=func.now())
    created_by: Mapped[uuid.UUID] = mapped_column(ForeignKey("profiles.id"))
