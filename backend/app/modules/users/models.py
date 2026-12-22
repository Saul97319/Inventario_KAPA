import uuid
from datetime import datetime
from enum import StrEnum
from typing import Any

from sqlalchemy import Boolean, CheckConstraint, Index, String, func, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, Timestamps


class Role(StrEnum):
    ADMIN = "ADMIN"
    TECHNICIAN = "TECHNICIAN"
    VIEWER = "VIEWER"


class Profile(Timestamps, Base):
    __tablename__ = "profiles"
    __table_args__ = (
        CheckConstraint("role IN ('ADMIN','TECHNICIAN','VIEWER')", name="role"),
        CheckConstraint("btrim(display_name) <> ''", name="display_name"),
        Index("uq_profiles_email_lower", func.lower(text("email")), unique=True),
    )

    # Igual al UUID emitido por Supabase Auth (ADR 0002).
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    display_name: Mapped[str] = mapped_column(String(120))
    email: Mapped[str] = mapped_column(String(254))
    role: Mapped[str] = mapped_column(String(20))
    is_active: Mapped[bool] = mapped_column(Boolean, server_default=text("true"), default=True)
    preferences: Mapped[dict[str, Any]] = mapped_column(
        JSONB, server_default=text("'{}'::jsonb"), default=dict
    )
    deactivated_at: Mapped[datetime | None]
