import uuid
from enum import StrEnum

from sqlalchemy import Boolean, CheckConstraint, ForeignKey, String, text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, Timestamps, UuidPk


class LocationType(StrEnum):
    WAREHOUSE = "WAREHOUSE"
    BUILDING = "BUILDING"
    FLOOR = "FLOOR"
    AREA = "AREA"


class Location(UuidPk, Timestamps, Base):
    __tablename__ = "locations"
    __table_args__ = (
        CheckConstraint("type IN ('WAREHOUSE','BUILDING','FLOOR','AREA')", name="type"),
        CheckConstraint("(type IN ('FLOOR','AREA')) = (parent_id IS NOT NULL)", name="parent"),
        CheckConstraint("code = upper(code) AND btrim(code) <> ''", name="code"),
    )
    code: Mapped[str] = mapped_column(String(40), unique=True)
    name: Mapped[str] = mapped_column(String(120))
    type: Mapped[str] = mapped_column(String(20))
    parent_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("locations.id"), index=True)
    is_active: Mapped[bool] = mapped_column(Boolean, server_default=text("true"), default=True)
