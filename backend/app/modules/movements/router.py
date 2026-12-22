import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Header, Response
from sqlalchemy import select

from app.core.errors import not_found
from app.db.session import FactoryDep, ReadSession
from app.modules.auth.deps import Adjuster, Mover, Reader, SettingsDep
from app.modules.movements import queries
from app.modules.movements.models import Movement, MovementType
from app.modules.movements.queries import Filters
from app.modules.movements.schemas import (
    AdjustIn,
    IssueIn,
    MovementDetail,
    MovementSummary,
    ReceiptIn,
    ReturnIn,
    ReverseIn,
)
from app.modules.movements.service import MovementService, Result
from app.modules.users.models import Profile
from app.shared.schemas import ApiModel, Page, Paging

router = APIRouter(prefix="/movements", tags=["Movimientos"])
Key = Annotated[uuid.UUID, Header(alias="Idempotency-Key")]


def get_service(factory: FactoryDep, settings: SettingsDep) -> MovementService:
    return MovementService(factory, settings)


Service = Annotated[MovementService, Depends(get_service)]


class ActorRef(ApiModel):
    id: uuid.UUID
    display_name: str


def _respond(result: Result, factory: FactoryDep, response: Response) -> MovementDetail:
    """201 si se creó; 200 si la clave ya se había confirmado y se devuelve el original."""
    response.status_code = 201 if result.created else 200
    with factory() as session:
        return queries.get_movement(session, result.movement_id)


@router.post("/receipts", status_code=201)
def receipt(
    body: ReceiptIn, key: Key, actor: Mover, svc: Service, factory: FactoryDep, response: Response
) -> MovementDetail:
    return _respond(svc.receipt(actor, key, body), factory, response)


@router.post("/opening", status_code=201)
def opening(
    body: ReceiptIn, key: Key, actor: Adjuster, svc: Service, factory: FactoryDep, response: Response
) -> MovementDetail:
    return _respond(svc.opening(actor, key, body), factory, response)


@router.post("/issues", status_code=201)
def issue(
    body: IssueIn, key: Key, actor: Mover, svc: Service, factory: FactoryDep, response: Response
) -> MovementDetail:
    return _respond(svc.issue(actor, key, body), factory, response)


@router.post("/returns", status_code=201)
def give_back(
    body: ReturnIn, key: Key, actor: Mover, svc: Service, factory: FactoryDep, response: Response
) -> MovementDetail:
    return _respond(svc.give_back(actor, key, body), factory, response)


@router.post("/quarantine", status_code=201)
def quarantine(
    body: AdjustIn, key: Key, actor: Adjuster, svc: Service, factory: FactoryDep, response: Response
) -> MovementDetail:
    return _respond(svc.adjust(actor, key, MovementType.QUARANTINE, body), factory, response)


@router.post("/release", status_code=201)
def release(
    body: AdjustIn, key: Key, actor: Adjuster, svc: Service, factory: FactoryDep, response: Response
) -> MovementDetail:
    return _respond(svc.adjust(actor, key, MovementType.RELEASE, body), factory, response)


@router.post("/write-off", status_code=201)
def write_off(
    body: AdjustIn, key: Key, actor: Adjuster, svc: Service, factory: FactoryDep, response: Response
) -> MovementDetail:
    return _respond(svc.adjust(actor, key, MovementType.WRITE_OFF, body), factory, response)


@router.post("/{movement_id}/reverse", status_code=201)
def reverse(
    movement_id: uuid.UUID,
    body: ReverseIn,
    key: Key,
    actor: Adjuster,
    svc: Service,
    factory: FactoryDep,
    response: Response,
) -> MovementDetail:
    return _respond(svc.reverse(actor, key, movement_id, body), factory, response)


@router.get("")
def list_movements(
    _: Reader, session: ReadSession, filters: Filters, paging: Paging, settings: SettingsDep
) -> Page[MovementSummary]:
    items, total = queries.list_movements(session, filters, paging, settings.tz)
    return Page(items=items, total=total, page=paging.page, page_size=paging.page_size)


@router.get("/actors")
def list_actors(_: Reader, session: ReadSession) -> list[ActorRef]:
    """Responsables para el filtro del historial (sin correo)."""
    rows = session.scalars(select(Profile).order_by(Profile.display_name))
    return [ActorRef.model_validate(r) for r in rows]


@router.get("/by-idempotency-key/{key}")
def by_key(key: uuid.UUID, actor: Reader, session: ReadSession) -> MovementDetail:
    movement_id = session.scalar(
        select(Movement.id).where(Movement.actor_id == actor.id, Movement.idempotency_key == key)
    )
    if movement_id is None:
        raise not_found("El movimiento", "MOVEMENT_NOT_FOUND")
    return queries.get_movement(session, movement_id)


@router.get("/{movement_id}")
def get_movement(movement_id: uuid.UUID, _: Reader, session: ReadSession) -> MovementDetail:
    return queries.get_movement(session, movement_id)
