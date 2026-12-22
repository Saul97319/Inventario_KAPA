import uuid
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, Query, UploadFile
from pydantic import AfterValidator, Field, StringConstraints
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.core.errors import conflict, invalid, not_found
from app.db.session import FactoryDep, ReadSession
from app.modules.audit import service as audit
from app.modules.auth.deps import CatalogWriter, Reader, SettingsDep
from app.modules.catalog import queries
from app.modules.catalog.models import Consumable, ConsumableCompatibility, ConsumableType, PrinterModel
from app.modules.catalog.queries import Availability, ConsumableOut, TypeOut
from app.modules.catalog.storage import ImageStore, get_image_store, process_image
from app.modules.inventory.models import ConsumableUnit
from app.shared.barcode import normalize_code
from app.shared.schemas import ApiInput, ApiModel, LongText, Name, Page, Paging, SearchText

router = APIRouter(tags=["Catálogo"])
Store = Annotated[ImageStore, Depends(get_image_store)]
PartNumber = Annotated[str, AfterValidator(normalize_code)]
Brand = Annotated[str, StringConstraints(min_length=1, max_length=60)]
TypeCode = Literal["TONER", "IMAGING_UNIT"]


class PrinterModelOut(ApiModel):
    id: uuid.UUID
    brand: str
    model: str
    description: str | None
    is_active: bool


class PrinterModelIn(ApiInput):
    brand: Brand = "Lexmark"
    model: Annotated[str, StringConstraints(min_length=1, max_length=60, to_upper=True)]
    description: LongText | None = None


class PrinterModelPatch(ApiInput):
    model: Annotated[str, StringConstraints(min_length=1, max_length=60, to_upper=True)] | None = None
    description: LongText | None = None
    is_active: bool | None = None


class ConsumableIn(ApiInput):
    type_code: TypeCode
    brand: Brand = "Lexmark"
    part_number: PartNumber
    name: Name
    description: LongText | None = None
    color: Annotated[str, StringConstraints(max_length=40)] | None = None
    rated_yield_pages: Annotated[int, Field(gt=0, le=10_000_000)] | None = None
    is_return_program: bool | None = None
    minimum_stock: Annotated[int, Field(ge=0, le=100_000)] = 0
    printer_model_ids: Annotated[list[uuid.UUID], Field(max_length=100)] = []


class ConsumablePatch(ApiInput):
    part_number: PartNumber | None = None
    name: Name | None = None
    description: LongText | None = None
    color: Annotated[str, StringConstraints(max_length=40)] | None = None
    rated_yield_pages: Annotated[int, Field(gt=0, le=10_000_000)] | None = None
    is_return_program: bool | None = None
    minimum_stock: Annotated[int, Field(ge=0, le=100_000)] | None = None
    printer_model_ids: Annotated[list[uuid.UUID], Field(max_length=100)] | None = None
    is_active: bool | None = None


_NOT_NULL = {"part_number", "name", "minimum_stock", "printer_model_ids", "is_active", "model"}


def _changes(body: ApiInput) -> dict[str, Any]:
    """Solo campos enviados. Un null explícito borra los campos opcionales y se rechaza en el resto."""
    data = body.model_dump(exclude_unset=True)
    for key, value in data.items():
        if value is None and key in _NOT_NULL:
            raise invalid("VALIDATION_ERROR", "Este campo no puede quedar vacío.", key)
    return data


@router.get("/consumable-types")
def list_types(_: Reader, session: ReadSession) -> list[TypeOut]:
    rows = session.scalars(
        select(ConsumableType).where(ConsumableType.is_active).order_by(ConsumableType.code.desc())
    )
    return [TypeOut.model_validate(r) for r in rows]


@router.get("/printer-models")
def list_printer_models(_: Reader, session: ReadSession) -> list[PrinterModelOut]:
    rows = session.scalars(select(PrinterModel).order_by(PrinterModel.brand, PrinterModel.model))
    return [PrinterModelOut.model_validate(r) for r in rows]


@router.post("/printer-models", status_code=201)
def create_printer_model(body: PrinterModelIn, actor: CatalogWriter, factory: FactoryDep) -> PrinterModelOut:
    with factory() as session, session.begin():
        row = PrinterModel(**body.model_dump())
        session.add(row)
        session.flush()
        audit.record(
            session,
            actor,
            "CATALOG_CREATED",
            "printer_model",
            entity_id=row.id,
            after=body.model_dump(),
            message=f"Creó el modelo {row.brand} {row.model}",
        )
        return PrinterModelOut.model_validate(row)


@router.patch("/printer-models/{model_id}")
def update_printer_model(
    model_id: uuid.UUID, body: PrinterModelPatch, actor: CatalogWriter, factory: FactoryDep
) -> PrinterModelOut:
    with factory() as session, session.begin():
        row = session.get(PrinterModel, model_id, with_for_update=True)
        if row is None:
            raise not_found("El modelo")
        changes = _changes(body)
        before, after = audit.diff({k: getattr(row, k) for k in changes}, changes)
        if after:
            for key, value in after.items():
                setattr(row, key, value)
            off = after.get("is_active") is False
            audit.record(
                session,
                actor,
                "CATALOG_DEACTIVATED" if off else "CATALOG_UPDATED",
                "printer_model",
                entity_id=row.id,
                before=before,
                after=after,
                message=f"{'Desactivó' if off else 'Editó'} el modelo {row.brand} {row.model}",
            )
        return PrinterModelOut.model_validate(row)


def _models(session: Session, ids: list[uuid.UUID], already: set[uuid.UUID]) -> dict[uuid.UUID, str]:
    """Modelos solicitados. Los inactivos solo se aceptan si ya estaban vinculados."""
    wanted = set(ids)
    rows = session.scalars(select(PrinterModel).where(PrinterModel.id.in_(wanted))).all()
    if len(rows) != len(wanted) or any(not r.is_active and r.id not in already for r in rows):
        raise invalid("INVALID_PRINTER_MODEL", "Algún modelo no existe o está inactivo.", "printer_model_ids")
    return {r.id: r.model for r in rows}


@router.get("/consumables")
def list_consumables(
    _: Reader,
    session: ReadSession,
    store: Store,
    paging: Paging,
    q: SearchText = None,
    type_code: TypeCode | None = None,
    printer_model_id: Annotated[list[uuid.UUID] | None, Query(max_length=50)] = None,
    availability: Availability | None = None,
    is_active: bool | None = None,
) -> Page[ConsumableOut]:
    items, total = queries.list_consumables(
        session,
        store,
        paging,
        q=q,
        type_code=type_code,
        model_ids=printer_model_id,
        stock_status=availability,
        is_active=is_active,
    )
    return Page(items=items, total=total, page=paging.page, page_size=paging.page_size)


@router.get("/consumables/{consumable_id}")
def get_consumable(consumable_id: uuid.UUID, _: Reader, session: ReadSession, store: Store) -> ConsumableOut:
    return queries.get_consumable(session, store, consumable_id)


@router.post("/consumables", status_code=201)
def create_consumable(
    body: ConsumableIn, actor: CatalogWriter, factory: FactoryDep, store: Store
) -> ConsumableOut:
    with factory() as session, session.begin():
        type_id = session.scalar(
            select(ConsumableType.id).where(ConsumableType.code == body.type_code, ConsumableType.is_active)
        )
        if type_id is None:
            raise invalid("INVALID_TYPE", "La categoría no está disponible.", "type_code")
        models = _models(session, body.printer_model_ids, set())
        fields = body.model_dump(exclude={"type_code", "printer_model_ids"})
        row = Consumable(**fields, type_id=type_id, created_by=actor.id)
        session.add(row)
        session.flush()
        session.add_all(ConsumableCompatibility(consumable_id=row.id, printer_model_id=m) for m in models)
        audit.record(
            session,
            actor,
            "CATALOG_CREATED",
            "consumable",
            entity_id=row.id,
            after={**fields, "type": body.type_code, "printer_models": sorted(models.values())},
            message=f"Creó la referencia {row.part_number}",
        )
        return queries.get_consumable(session, store, row.id)


@router.patch("/consumables/{consumable_id}")
def update_consumable(
    consumable_id: uuid.UUID, body: ConsumablePatch, actor: CatalogWriter, factory: FactoryDep, store: Store
) -> ConsumableOut:
    with factory() as session, session.begin():
        row = session.get(Consumable, consumable_id, with_for_update=True)
        if row is None:
            raise not_found("La referencia", "PRODUCT_NOT_FOUND")
        changes = _changes(body)
        wanted_models = changes.pop("printer_model_ids", None)
        before, after = audit.diff({k: getattr(row, k) for k in changes}, changes)
        if "part_number" in after and session.scalar(
            select(ConsumableUnit.id).where(ConsumableUnit.consumable_id == row.id).limit(1)
        ):
            raise conflict(
                "PART_NUMBER_IN_USE",
                "El número de parte no puede cambiar porque ya tiene unidades. Crea una referencia nueva.",
            )
        if after:
            for key, value in after.items():
                setattr(row, key, value)
            off = after.get("is_active") is False
            audit.record(
                session,
                actor,
                "CATALOG_DEACTIVATED" if off else "CATALOG_UPDATED",
                "consumable",
                entity_id=row.id,
                before=before,
                after=after,
                message=f"{'Desactivó' if off else 'Editó'} la referencia {row.part_number}",
            )
        if wanted_models is not None:
            current = dict(
                session.execute(
                    select(PrinterModel.id, PrinterModel.model)
                    .join(
                        ConsumableCompatibility, ConsumableCompatibility.printer_model_id == PrinterModel.id
                    )
                    .where(ConsumableCompatibility.consumable_id == row.id)
                ).all()
            )
            models = _models(session, wanted_models, set(current))
            if set(models) != set(current):
                session.execute(
                    delete(ConsumableCompatibility).where(
                        ConsumableCompatibility.consumable_id == row.id,
                        ConsumableCompatibility.printer_model_id.in_(set(current) - set(models)),
                    )
                )
                session.add_all(
                    ConsumableCompatibility(consumable_id=row.id, printer_model_id=m)
                    for m in set(models) - set(current)
                )
                row.updated_at = func.now()
                audit.record(
                    session,
                    actor,
                    "COMPATIBILITY_CHANGED",
                    "consumable",
                    entity_id=row.id,
                    before={"printer_models": sorted(current.values())},
                    after={"printer_models": sorted(models.values())},
                    message=f"Cambió la compatibilidad de {row.part_number}",
                )
        session.flush()
        return queries.get_consumable(session, store, row.id)


def _swap_image(
    factory: FactoryDep, actor: CatalogWriter, consumable_id: uuid.UUID, store: ImageStore, key: str | None
) -> ConsumableOut:
    with factory() as session, session.begin():
        row = session.get(Consumable, consumable_id, with_for_update=True)
        if row is None:
            raise not_found("La referencia", "PRODUCT_NOT_FOUND")
        old = row.image_object_key
        if key is None and old is None:
            return queries.get_consumable(session, store, row.id)
        row.image_object_key = key
        audit.record(
            session,
            actor,
            "IMAGE_CHANGED",
            "consumable",
            entity_id=row.id,
            before={"has_image": old is not None},
            after={"has_image": key is not None},
            message=f"{'Cambió' if key else 'Eliminó'} la imagen de {row.part_number}",
        )
        result = queries.get_consumable(session, store, row.id)
    if old:
        store.delete(old)
    return result


@router.post("/consumables/{consumable_id}/image")
def upload_image(
    consumable_id: uuid.UUID,
    file: UploadFile,
    actor: CatalogWriter,
    factory: FactoryDep,
    store: Store,
    settings: SettingsDep,
) -> ConsumableOut:
    data = process_image(file.file.read(settings.max_image_bytes + 1), settings)
    with factory() as session:
        if session.get(Consumable, consumable_id) is None:
            raise not_found("La referencia", "PRODUCT_NOT_FOUND")
    key = store.upload(data)
    try:
        return _swap_image(factory, actor, consumable_id, store, key)
    except Exception:
        store.delete(key)
        raise


@router.delete("/consumables/{consumable_id}/image")
def delete_image(
    consumable_id: uuid.UUID, actor: CatalogWriter, factory: FactoryDep, store: Store
) -> ConsumableOut:
    return _swap_image(factory, actor, consumable_id, store, None)
