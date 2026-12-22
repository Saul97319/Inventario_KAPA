import uuid

from fastapi import APIRouter, Response

from app.core.errors import AppError
from app.db.session import FactoryDep
from app.modules.audit import service as audit
from app.modules.auth.actor import ROLE_PERMISSIONS, Permission
from app.modules.auth.deps import IdentityDep, Reader, SettingsDep
from app.modules.users.models import Profile
from app.shared.schemas import ApiInput, ApiModel

router = APIRouter(tags=["Sesión"])


class Preferences(ApiModel):
    scan_sound: bool = False
    scan_vibration: bool = True


class PreferencesPatch(ApiInput):
    scan_sound: bool | None = None
    scan_vibration: bool | None = None


class AppConfig(ApiModel):
    name: str
    timezone: str
    max_batch_size: int
    issue_reason_required: bool
    max_image_bytes: int


class Me(ApiModel):
    id: uuid.UUID
    display_name: str
    email: str
    role: str
    permissions: list[Permission]
    preferences: Preferences
    app: AppConfig


def _me(profile: Profile, settings: SettingsDep) -> Me:
    return Me(
        id=profile.id,
        display_name=profile.display_name,
        email=profile.email,
        role=profile.role,
        permissions=sorted(ROLE_PERMISSIONS[profile.role]),
        preferences=Preferences(**profile.preferences),
        app=AppConfig(
            name=settings.app_name,
            timezone=settings.app_timezone,
            max_batch_size=settings.max_batch_size,
            issue_reason_required=settings.issue_reason_required,
            max_image_bytes=settings.max_image_bytes,
        ),
    )


@router.get("/me")
def me(actor: Reader, identity: IdentityDep, factory: FactoryDep, settings: SettingsDep) -> Me:
    with factory() as session, session.begin():
        profile = session.get_one(Profile, actor.id)
        audit.record_once(
            session,
            actor,
            "AUTH_LOGIN_SUCCESS",
            f"login:{identity.session_key}"[:64],
            message="Sesión verificada por primera vez",
        )
        return _me(profile, settings)


@router.patch("/me/preferences")
def update_preferences(
    body: PreferencesPatch, actor: Reader, factory: FactoryDep, settings: SettingsDep
) -> Me:
    with factory() as session, session.begin():
        profile = session.get(Profile, actor.id, with_for_update=True)
        if profile is None:
            raise AppError(403, "PROFILE_NOT_AUTHORIZED", "Tu cuenta no tiene acceso a este sistema.")
        profile.preferences = {**profile.preferences, **body.model_dump(exclude_none=True)}
        session.flush()
        return _me(profile, settings)


@router.post("/me/logout", status_code=204)
def logout(actor: Reader, identity: IdentityDep, factory: FactoryDep) -> Response:
    """Registra un cierre de sesión explícito. La sesión la revoca Supabase Auth desde el cliente."""
    with factory() as session, session.begin():
        audit.record_once(
            session,
            actor,
            "AUTH_LOGOUT",
            f"logout:{identity.session_key}"[:64],
            message="Cierre de sesión solicitado",
        )
    return Response(status_code=204)
