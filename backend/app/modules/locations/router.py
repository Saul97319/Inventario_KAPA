import uuid
from typing import Annotated

from fastapi import APIRouter
from pydantic import StringConstraints
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.errors import conflict, invalid, not_found
from app.db.session import FactoryDep, ReadSession
from app.modules.audit import service as audit
from app.modules.auth.deps import LocationWriter, Reader
from app.modules.inventory.models import ConsumableUnit
from app.modules.locations.models import Location, LocationType
from app.shared.schemas import ApiInput, ApiModel, Name

router = APIRouter(prefix="/locations", tags=["Ubicaciones"])

Code = Annotated[str, StringConstraints(to_upper=True, pattern=r"^[A-Za-z0-9][A-Za-z0-9_.-]{0,39}$")]
_PARENTS = {
    LocationType.FLOOR: {LocationType.BUILDING},
    LocationType.AREA: {LocationType.BUILDING, LocationType.FLOOR},
}


class LocationOut(ApiModel):
    id: uuid.UUID
    code: str
    name: str
    type: LocationType
    parent_id: uuid.UUID | None
    is_active: bool
    path: str


class LocationIn(ApiInput):
    code: Code
    name: Name
    type: LocationType
    parent_id: uuid.UUID | None = None


class LocationPatch(ApiInput):
    code: Code | None = None
    name: Name | None = None
    is_active: bool | None = None


def location_paths(session: Session) -> dict[uuid.UUID, LocationOut]:
    """Todas las ubicaciones con su ruta legible. El catálogo es pequeño, se carga completo."""
    rows = {r.id: r for r in session.scalars(select(Location))}

    def path(row: Location) -> str:
        parent = rows.get(row.parent_id) if row.parent_id else None
        return f"{path(parent)} / {row.name}" if parent else row.name

    return {
        r.id: LocationOut(
            id=r.id,
            code=r.code,
            name=r.name,
            type=LocationType(r.type),
            parent_id=r.parent_id,
            is_active=r.is_active,
            path=path(r),
        )
        for r in rows.values()
    }


@router.get("")
def list_locations(_: Reader, session: ReadSession) -> list[LocationOut]:
    return sorted(location_paths(session).values(), key=lambda x: (x.type != "WAREHOUSE", x.path))


@router.post("", status_code=201)
def create_location(body: LocationIn, actor: LocationWriter, factory: FactoryDep) -> LocationOut:
    with factory() as session, session.begin():
        allowed = _PARENTS.get(body.type)
        if allowed is None and body.parent_id:
            raise invalid(
                "INVALID_PARENT", "Este tipo de ubicación no lleva ubicación superior.", "parent_id"
            )
        if allowed:
            parent = session.get(Location, body.parent_id, with_for_update=True) if body.parent_id else None
            if parent is None or parent.type not in allowed or not parent.is_active:
                raise invalid(
                    "INVALID_PARENT", "Selecciona una ubicación superior activa y compatible.", "parent_id"
                )
        row = Location(code=body.code, name=body.name, type=body.type, parent_id=body.parent_id)
        session.add(row)
        session.flush()
        audit.record(
            session,
            actor,
            "LOCATION_CREATED",
            "location",
            entity_id=row.id,
            after=body.model_dump(mode="json"),
            message=f"Creó la ubicación {row.name}",
        )
        return location_paths(session)[row.id]


@router.patch("/{location_id}")
def update_location(
    location_id: uuid.UUID, body: LocationPatch, actor: LocationWriter, factory: FactoryDep
) -> LocationOut:
    with factory() as session, session.begin():
        row = session.get(Location, location_id, with_for_update=True)
        if row is None:
            raise not_found("La ubicación")
        changes = body.model_dump(exclude_none=True)
        before, after = audit.diff({k: getattr(row, k) for k in changes}, changes)
        if not after:
            return location_paths(session)[row.id]
        if after.get("is_active") is False:
            stock = session.scalar(
                select(func.count())
                .select_from(ConsumableUnit)
                .where(
                    ConsumableUnit.current_location_id == row.id,
                    ConsumableUnit.state.in_(["AVAILABLE", "QUARANTINED"]),
                )
            )
            if stock:
                raise conflict(
                    "LOCATION_HAS_STOCK", f"La ubicación aún tiene {stock} unidades en existencia."
                )
            if session.scalar(
                select(Location.id).where(Location.parent_id == row.id, Location.is_active).limit(1)
            ):
                raise conflict("LOCATION_HAS_CHILDREN", "Desactiva primero las ubicaciones que contiene.")
        if after.get("is_active") is True and row.parent_id:
            parent = session.get(Location, row.parent_id, with_for_update=True)
            if parent is None or not parent.is_active:
                raise conflict("PARENT_INACTIVE", "Activa primero la ubicación superior.")
        for key, value in after.items():
            setattr(row, key, value)
        action = "LOCATION_DEACTIVATED" if after.get("is_active") is False else "LOCATION_UPDATED"
        audit.record(
            session,
            actor,
            action,
            "location",
            entity_id=row.id,
            before=before,
            after=after,
            message=f"{'Desactivó' if action == 'LOCATION_DEACTIVATED' else 'Editó'} la ubicación {row.name}",
        )
        return location_paths(session)[row.id]
