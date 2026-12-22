import hashlib
import threading
import time
import uuid
from dataclasses import dataclass
from functools import lru_cache
from typing import Any, Protocol

import httpx
import jwt

from app.core.config import Settings, get_settings
from app.core.errors import AppError

_CACHE_SECONDS = 30.0


@dataclass(frozen=True)
class Identity:
    user_id: uuid.UUID
    email: str | None
    session_key: str  # huella de la sesión; nunca el token


class TokenVerifier(Protocol):
    def verify(self, token: str) -> Identity: ...


def _unauthorized() -> AppError:
    return AppError(401, "UNAUTHENTICATED", "Tu sesión no es válida o expiró. Inicia sesión de nuevo.")


def _unavailable() -> AppError:
    return AppError(503, "AUTH_UNAVAILABLE", "No es posible verificar tu sesión en este momento.")


def _identity(claims: dict[str, Any], token: str) -> Identity:
    try:
        user_id = uuid.UUID(str(claims["sub"]))
    except (KeyError, ValueError):
        raise _unauthorized() from None
    session = str(claims.get("session_id") or token)
    return Identity(user_id, claims.get("email"), hashlib.sha256(session.encode()).hexdigest())


class RemoteVerifier:
    """Valida el token contra Supabase Auth. Caché breve: una sesión revocada puede vivir hasta 30 s más.
    El perfil (rol y estado) nunca se almacena en caché."""

    def __init__(self, settings: Settings) -> None:
        self._url = f"{settings.supabase_url}/auth/v1/user"
        self._key = settings.supabase_publishable_key
        self._client = httpx.Client(timeout=settings.request_timeout_seconds)
        self._cache: dict[str, tuple[float, Identity]] = {}
        self._lock = threading.Lock()

    def verify(self, token: str) -> Identity:
        digest = hashlib.sha256(token.encode()).hexdigest()
        now = time.time()
        with self._lock:
            cached = self._cache.get(digest)
        if cached and cached[0] > now:
            return cached[1]
        try:
            response = self._client.get(
                self._url, headers={"apikey": self._key, "Authorization": f"Bearer {token}"}
            )
        except httpx.HTTPError:
            raise _unavailable() from None
        if response.status_code >= 500 or response.status_code == 429:
            raise _unavailable()
        if response.status_code != 200:
            raise _unauthorized()
        # Auth ya validó firma y vigencia de este mismo token; aquí solo se leen sus claims.
        try:
            claims = jwt.decode(token, options={"verify_signature": False})
        except jwt.InvalidTokenError:
            raise _unauthorized() from None
        if str(claims.get("sub")) != str(response.json().get("id")):
            raise _unauthorized()
        identity = _identity(claims, token)
        expires = min(now + _CACHE_SECONDS, float(claims.get("exp", now)))
        with self._lock:
            if len(self._cache) > 1000:
                self._cache = {k: v for k, v in self._cache.items() if v[0] > now}
            self._cache[digest] = (expires, identity)
        return identity


class JwksVerifier:
    """Validación local con las claves asimétricas del proyecto."""

    def __init__(self, settings: Settings) -> None:
        self._issuer = f"{settings.browser_supabase_url}/auth/v1"
        self._audience = settings.jwt_audience
        self._keys = jwt.PyJWKClient(
            f"{settings.supabase_url}/auth/v1/.well-known/jwks.json",
            cache_keys=True,
            timeout=int(settings.request_timeout_seconds),
        )

    def verify(self, token: str) -> Identity:
        try:
            key = self._keys.get_signing_key_from_jwt(token)
            claims = jwt.decode(
                token,
                key.key,
                algorithms=["ES256", "RS256"],
                audience=self._audience,
                issuer=self._issuer,
                options={"require": ["exp", "sub", "aud", "iss"]},
            )
        except jwt.PyJWKClientConnectionError:
            raise _unavailable() from None
        except (jwt.InvalidTokenError, jwt.PyJWKClientError):
            raise _unauthorized() from None
        return _identity(claims, token)


@lru_cache
def get_verifier() -> TokenVerifier:
    settings = get_settings()
    return JwksVerifier(settings) if settings.auth_verify_mode == "jwks" else RemoteVerifier(settings)
