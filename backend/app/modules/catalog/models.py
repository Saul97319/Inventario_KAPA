import uuid

from sqlalchemy import Boolean, CheckConstraint, ForeignKey, Index, Integer, String, func, text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, Timestamps, UuidPk


class PrinterModel(UuidPk, Timestamps, Base):
    __tablename__ = "printer_models"
    __table_args__ = (
        Index(
            "uq_printer_models_brand_model", func.lower(text("brand")), func.lower(text("model")), unique=True
        ),
    )
    brand: Mapped[str] = mapped_column(String(60))
    model: Mapped[str] = mapped_column(String(60))
    description: Mapped[str | None] = mapped_column(String(500))
    is_active: Mapped[bool] = mapped_column(Boolean, server_default=text("true"), default=True)


class ConsumableType(UuidPk, Base):
    __tablename__ = "consumable_types"
    code: Mapped[str] = mapped_column(String(30), unique=True)
    display_name: Mapped[str] = mapped_column(String(60))
    is_active: Mapped[bool] = mapped_column(Boolean, server_default=text("true"), default=True)


class ConsumableCompatibility(Base):
    __tablename__ = "consumable_compatibilities"
    __table_args__ = (Index("ix_consumable_compatibilities_printer_model_id", "printer_model_id"),)
    consumable_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("consumables.id"), primary_key=True)
    printer_model_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("printer_models.id"), primary_key=True)


class Consumable(UuidPk, Timestamps, Base):
    __tablename__ = "consumables"
    __table_args__ = (
        Index("uq_consumables_brand_part_number", func.lower(text("brand")), "part_number", unique=True),
        Index("ix_consumables_part_number", "part_number"),
        CheckConstraint("part_number ~ '^[A-Z0-9]{1,64}$'", name="part_number"),
        CheckConstraint("minimum_stock >= 0", name="minimum_stock"),
        CheckConstraint("rated_yield_pages IS NULL OR rated_yield_pages > 0", name="rated_yield_pages"),
    )
    type_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("consumable_types.id"))
    brand: Mapped[str] = mapped_column(String(60))
    part_number: Mapped[str] = mapped_column(String(64))
    name: Mapped[str] = mapped_column(String(120))
    description: Mapped[str | None] = mapped_column(String(500))
    color: Mapped[str | None] = mapped_column(String(40))
    rated_yield_pages: Mapped[int | None] = mapped_column(Integer)
    is_return_program: Mapped[bool | None] = mapped_column(Boolean)
    minimum_stock: Mapped[int] = mapped_column(Integer, server_default=text("0"), default=0)
    image_object_key: Mapped[str | None] = mapped_column(String(200))
    is_active: Mapped[bool] = mapped_column(Boolean, server_default=text("true"), default=True)
    created_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("profiles.id"))

    type: Mapped[ConsumableType] = relationship(lazy="raise")
    printer_models: Mapped[list[PrinterModel]] = relationship(
        secondary="inventory_app.consumable_compatibilities", lazy="raise", order_by="PrinterModel.model"
    )
