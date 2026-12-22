import uuid
from datetime import datetime
from typing import Any, Literal

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, selectinload

from app.core.errors import not_found
from app.db.base import AnySelect
from app.modules.catalog.models import Consumable, ConsumableCompatibility, ConsumableType
from app.modules.catalog.storage import ImageStore
from app.modules.inventory.models import ConsumableUnit
from app.shared.schemas import ApiModel, PageParams, like

Availability = Literal["IN_STOCK", "LOW", "OUT"]


class TypeOut(ApiModel):
    id: uuid.UUID
    code: str
    display_name: str


class PrinterModelRef(ApiModel):
    id: uuid.UUID
    brand: str
    model: str


class ConsumableOut(ApiModel):
    id: uuid.UUID
    type: TypeOut
    brand: str
    part_number: str
    name: str
    description: str | None
    color: str | None
    rated_yield_pages: int | None
    is_return_program: bool | None
    minimum_stock: int
    is_active: bool
    image_url: str | None
    printer_models: list[PrinterModelRef]
    available: int
    issued: int
    quarantined: int
    written_off: int
    availability: Availability
    updated_at: datetime


def stock_subquery() -> Any:
    """Existencias por referencia. Única definición de «disponible» en el sistema."""
    state = ConsumableUnit.state
    return (
        select(
            ConsumableUnit.consumable_id.label("consumable_id"),
            func.count().filter(state == "AVAILABLE").label("available"),
            func.count().filter(state == "ISSUED").label("issued"),
            func.count().filter(state == "QUARANTINED").label("quarantined"),
            func.count().filter(state == "WRITTEN_OFF").label("written_off"),
        )
        .group_by(ConsumableUnit.consumable_id)
        .subquery("stock")
    )


def availability(available: int, minimum: int) -> Availability:
    if available == 0:
        return "OUT"
    return "LOW" if available <= minimum else "IN_STOCK"


def compatible_with(model_ids: list[uuid.UUID]) -> Any:
    """Subconsulta IN, no JOIN: una referencia compatible con varios modelos se cuenta una vez."""
    return select(ConsumableCompatibility.consumable_id).where(
        ConsumableCompatibility.printer_model_id.in_(model_ids)
    )


def consumable_query(
    *,
    q: str | None = None,
    type_code: str | None = None,
    model_ids: list[uuid.UUID] | None = None,
    stock_status: Availability | None = None,
    is_active: bool | None = None,
) -> tuple[AnySelect, Any]:
    stock = stock_subquery()
    available = func.coalesce(stock.c.available, 0)
    query = select(
        Consumable,
        available.label("available"),
        func.coalesce(stock.c.issued, 0).label("issued"),
        func.coalesce(stock.c.quarantined, 0).label("quarantined"),
        func.coalesce(stock.c.written_off, 0).label("written_off"),
    ).outerjoin(stock, stock.c.consumable_id == Consumable.id)
    if q:
        term = like(q)
        by_serial = select(ConsumableUnit.consumable_id).where(ConsumableUnit.serial_number.ilike(term))
        query = query.where(
            or_(Consumable.part_number.ilike(term), Consumable.name.ilike(term), Consumable.id.in_(by_serial))
        )
    if type_code:
        query = query.where(
            Consumable.type_id
            == select(ConsumableType.id).where(ConsumableType.code == type_code).scalar_subquery()
        )
    if model_ids:
        query = query.where(Consumable.id.in_(compatible_with(model_ids)))
    if is_active is not None:
        query = query.where(Consumable.is_active == is_active)
    if stock_status == "OUT":
        query = query.where(available == 0)
    elif stock_status == "LOW":
        query = query.where(available > 0, available <= Consumable.minimum_stock)
    elif stock_status == "IN_STOCK":
        query = query.where(available > Consumable.minimum_stock)
    return query, available


def with_relations(query: AnySelect) -> AnySelect:
    return query.options(selectinload(Consumable.type), selectinload(Consumable.printer_models))


def to_out(rows: list[Any], store: ImageStore) -> list[ConsumableOut]:
    urls = store.signed_urls([r[0].image_object_key for r in rows if r[0].image_object_key])
    return [
        ConsumableOut(
            **{
                f: getattr(c, f)
                for f in (
                    "id",
                    "brand",
                    "part_number",
                    "name",
                    "description",
                    "color",
                    "rated_yield_pages",
                    "is_return_program",
                    "minimum_stock",
                    "is_active",
                    "updated_at",
                )
            },
            type=TypeOut.model_validate(c.type),
            printer_models=[PrinterModelRef.model_validate(m) for m in c.printer_models],
            image_url=urls.get(c.image_object_key),
            available=available,
            issued=issued,
            quarantined=quarantined,
            written_off=written_off,
            availability=availability(available, c.minimum_stock),
        )
        for c, available, issued, quarantined, written_off in rows
    ]


def list_consumables(
    session: Session, store: ImageStore, paging: PageParams, **filters: Any
) -> tuple[list[ConsumableOut], int]:
    query, _ = consumable_query(**filters)
    total = session.scalar(select(func.count()).select_from(query.order_by(None).subquery())) or 0
    rows = session.execute(
        with_relations(query)
        .order_by(Consumable.name, Consumable.id)
        .offset(paging.offset)
        .limit(paging.page_size)
    ).all()
    return to_out(list(rows), store), total


def get_consumable(session: Session, store: ImageStore, consumable_id: uuid.UUID) -> ConsumableOut:
    query, _ = consumable_query()
    rows = session.execute(
        with_relations(query).where(Consumable.id == consumable_id).execution_options(populate_existing=True)
    ).all()
    if not rows:
        raise not_found("La referencia", "PRODUCT_NOT_FOUND")
    return to_out(list(rows), store)[0]


def find_by_part_number(session: Session, store: ImageStore, part_number: str) -> ConsumableOut | None:
    query, _ = consumable_query()
    rows = session.execute(with_relations(query).where(Consumable.part_number == part_number).limit(1)).all()
    return to_out(list(rows), store)[0] if rows else None
