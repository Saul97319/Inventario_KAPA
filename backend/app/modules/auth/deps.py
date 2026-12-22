from collections.abc import Callable
from typing import Annotated

from fastapi import Depends, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.core.config import Settings, get_settings
from app.core.errors import AppError
from app.core.ratelimit import limiter
from app.db.session import FactoryDep
from app.modules.audit import service as audit
from app.modules.auth.actor import Actor, Permission
from app.modules.auth.verifier import Identity, TokenVerifier, get_verifier
from app.modules.users.models import Profile

SettingsDep = Annotated[Settings, Depends(get_settings)]
_bearer = HTTPBearer(auto_error=False)


def get_identity(
    request: Request,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)],
    verifier: Annotated[TokenVerifier, Depends(get_verifier)],
) -> Identity:
    client = f"auth:{request.client.host if request.client else 'unknown'}"
    if limiter.is_blocked(client, 60):
        raise AppError(429, "RATE_LIMITED", "Demasiados intentos. Espera un momento.")
    try:
        if credentials is None:
            raise AppError(401, "UNAUTHENTICATED", "Inicia sesión para continuar.")
        return verifier.verify(credentials.credentials)
    except AppError as exc:
        if exc.status == 401:
            limiter.hit(client)
        raise


IdentityDep = Annotated[Identity, Depends(get_identity)]


def get_actor(request: Request, identity: IdentityDep, factory: FactoryDep, settings: SettingsDep) -> Actor:
    with factory() as session:
        profile = session.get(Profile, identity.user_id)
    if profile is None:
        raise AppError(403, "PROFILE_NOT_AUTHORIZED", "Tu cuenta no tiene acceso a este sistema.")
    actor = Actor(profile.id, profile.display_name, profile.role)
    if not profile.is_active:
        limiter.check(f"inactive:{actor.id}", 30)
        audit.record_separately(
            factory, actor, "ACCESS_DENIED", "session", outcome="DENIED", message="Cuenta desactivada"
        )
        raise AppError(403, "PROFILE_INACTIVE", "Tu cuenta está desactivada. Contacta a la administración.")
    if request.method not in ("GET", "HEAD"):
        limiter.check(f"mutation:{actor.id}", settings.mutations_per_minute)
    return actor


def require(permission: Permission) -> Callable[..., Actor]:
    def dependency(
        request: Request, actor: Annotated[Actor, Depends(get_actor)], factory: FactoryDep
    ) -> Actor:
        if not actor.can(permission):
            route = getattr(request.scope.get("route"), "path", "")
            audit.record_separately(
                factory,
                actor,
                "ACCESS_DENIED",
                "endpoint",
                outcome="DENIED",
                extra={"method": request.method, "route": route, "permission": permission.value},
                message=f"Permiso insuficiente: {request.method} {route}",
            )
            raise AppError(403, "FORBIDDEN", "No tienes permiso para realizar esta acción.")
        return actor

    return dependency


Reader = Annotated[Actor, Depends(require(Permission.READ))]
Mover = Annotated[Actor, Depends(require(Permission.MOVE))]
Adjuster = Annotated[Actor, Depends(require(Permission.ADJUST))]
CatalogWriter = Annotated[Actor, Depends(require(Permission.CATALOG_WRITE))]
LocationWriter = Annotated[Actor, Depends(require(Permission.LOCATION_WRITE))]
AuditReader = Annotated[Actor, Depends(require(Permission.AUDIT_READ))]
Exporter = Annotated[Actor, Depends(require(Permission.EXPORT))]
UserManager = Annotated[Actor, Depends(require(Permission.USERS_MANAGE))]
