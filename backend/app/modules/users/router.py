import uuid
from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends
from pydantic import StringConstraints
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.core.errors import conflict, not_found
from app.core.ratelimit import limiter
from app.db.session import FactoryDep, ReadSession
from app.modules.audit import service as audit
from app.modules.auth.deps import UserManager
from app.modules.users.models import Profile, Role
from app.modules.users.supabase_admin import AuthAdmin, get_auth_admin
from app.shared.schemas import ApiInput, ApiModel, Name, Page, Paging, SearchText, like

router = APIRouter(prefix="/users", tags=["Usuarios"])

Email = Annotated[
    str,
    StringConstraints(to_lower=True, max_length=254, pattern=r"^[^@\s<>\"']+@[^@\s<>\"']+\.[^@\s<>\"']+$"),
]


class UserOut(ApiModel):
    id: uuid.UUID
    display_name: str
    email: str
    role: Role
    is_active: bool
    created_at: datetime
    deactivated_at: datetime | None


class InviteIn(ApiInput):
    email: Email
    display_name: Name
    role: Role


class RoleIn(ApiInput):
    role: Role


class StatusIn(ApiInput):
    is_active: bool


@router.get("")
def list_users(
    _: UserManager, session: ReadSession, paging: Paging, q: SearchText = None, role: Role | None = None
) -> Page[UserOut]:
    query = select(Profile)
    if q:
        query = query.where(or_(Profile.display_name.ilike(like(q)), Profile.email.ilike(like(q))))
    if role:
        query = query.where(Profile.role == role)
    total = session.scalar(select(func.count()).select_from(query.subquery())) or 0
    rows = session.scalars(
        query.order_by(Profile.display_name, Profile.id).offset(paging.offset).limit(paging.page_size)
    )
    return Page(
        items=[UserOut.model_validate(r) for r in rows],
        total=total,
        page=paging.page,
        page_size=paging.page_size,
    )


@router.post("/invite", status_code=201)
def invite(
    body: InviteIn,
    actor: UserManager,
    factory: FactoryDep,
    auth_admin: Annotated[AuthAdmin, Depends(get_auth_admin)],
) -> UserOut:
    limiter.check(f"invite:{actor.id}", 10)
    with factory() as session:
        if session.scalar(select(Profile.id).where(func.lower(Profile.email) == body.email)):
            raise conflict("USER_EXISTS", "Ya existe un usuario con ese correo.")
    # Si la transacción siguiente falla, la cuenta Auth queda sin perfil y, por tanto, sin acceso.
    # Repetir la invitación la concilia.
    user_id = auth_admin.invite(body.email, body.display_name)
    with factory() as session, session.begin():
        if session.get(Profile, user_id):
            raise conflict("USER_EXISTS", "Ya existe un usuario para esa cuenta.")
        profile = Profile(id=user_id, display_name=body.display_name, email=body.email, role=body.role)
        session.add(profile)
        session.flush()
        audit.record(
            session,
            actor,
            "USER_INVITED",
            "profile",
            entity_id=user_id,
            after={"display_name": body.display_name, "role": body.role},
            message=f"Invitó a {body.display_name} como {body.role}",
        )
        return UserOut.model_validate(profile)


def _lock_target(session: Session, user_id: uuid.UUID) -> Profile:
    """Bloquea en orden fijo administradores activos y objetivo; serializa degradaciones simultáneas."""
    rows = session.scalars(
        select(Profile)
        .where(or_(Profile.id == user_id, (Profile.role == Role.ADMIN) & Profile.is_active))
        .order_by(Profile.id)
        .with_for_update()
    ).all()
    target = next((r for r in rows if r.id == user_id), None)
    if target is None:
        raise not_found("El usuario")
    return target


def _ensure_other_admin(session: Session, target: Profile) -> None:
    others = session.scalar(
        select(func.count())
        .select_from(Profile)
        .where(Profile.role == Role.ADMIN, Profile.is_active, Profile.id != target.id)
    )
    if target.role == Role.ADMIN and target.is_active and not others:
        raise conflict("LAST_ADMIN", "Debe existir al menos un administrador activo.")


@router.patch("/{user_id}/role")
def change_role(user_id: uuid.UUID, body: RoleIn, actor: UserManager, factory: FactoryDep) -> UserOut:
    with factory() as session, session.begin():
        target = _lock_target(session, user_id)
        if target.role != body.role:
            if body.role != Role.ADMIN:
                _ensure_other_admin(session, target)
            before = target.role
            target.role = body.role
            audit.record(
                session,
                actor,
                "ROLE_CHANGED",
                "profile",
                entity_id=target.id,
                before={"role": before},
                after={"role": body.role},
                message=f"Cambió el rol de {target.display_name}",
            )
            session.refresh(target)
        return UserOut.model_validate(target)


@router.patch("/{user_id}/status")
def change_status(user_id: uuid.UUID, body: StatusIn, actor: UserManager, factory: FactoryDep) -> UserOut:
    with factory() as session, session.begin():
        target = _lock_target(session, user_id)
        if target.is_active != body.is_active:
            if not body.is_active:
                _ensure_other_admin(session, target)
            target.is_active = body.is_active
            target.deactivated_at = None if body.is_active else datetime.now(UTC)
            audit.record(
                session,
                actor,
                "USER_ACTIVATED" if body.is_active else "USER_DEACTIVATED",
                "profile",
                entity_id=target.id,
                before={"is_active": not body.is_active},
                after={"is_active": body.is_active},
                message=f"{'Activó' if body.is_active else 'Desactivó'} a {target.display_name}",
            )
            session.refresh(target)
        return UserOut.model_validate(target)
