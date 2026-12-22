import uuid
from functools import lru_cache
from typing import Any, Protocol

import httpx

from app.core.config import Settings, get_settings
from app.core.errors import AppError


class AuthAdmin(Protocol):
    def invite(self, email: str, display_name: str) -> uuid.UUID: ...
    def get_email(self, user_id: uuid.UUID) -> str | None: ...


def _unavailable() -> AppError:
    return AppError(503, "AUTH_UNAVAILABLE", "El servicio de cuentas no está disponible. Intenta de nuevo.")


class SupabaseAuthAdmin:
    def __init__(self, settings: Settings) -> None:
        if settings.supabase_secret_key is None:
            raise AppError(
                503, "AUTH_ADMIN_NOT_CONFIGURED", "La administración de cuentas no está configurada."
            )
        key = settings.supabase_secret_key.get_secret_value()
        self._redirect = f"{settings.app_base_url}/establecer-contrasena"
        self._client = httpx.Client(
            base_url=f"{settings.supabase_url}/auth/v1",
            headers={"apikey": key, "Authorization": f"Bearer {key}"},
            timeout=settings.request_timeout_seconds,
        )

    def _request(self, method: str, path: str, **kwargs: Any) -> httpx.Response:
        try:
            response = self._client.request(method, path, **kwargs)
        except httpx.HTTPError:
            raise _unavailable() from None
        if response.status_code >= 500 or response.status_code in (401, 403):
            raise _unavailable()
        if response.status_code == 429:
            raise AppError(429, "EMAIL_RATE_LIMITED", "Se alcanzó el límite de correos. Espera unos minutos.")
        return response

    def invite(self, email: str, display_name: str) -> uuid.UUID:
        response = self._request(
            "POST",
            "/invite",
            params={"redirect_to": self._redirect},
            json={"email": email, "data": {"display_name": display_name}},
        )
        if response.status_code == 200:
            return uuid.UUID(response.json()["id"])
        if response.json().get("error_code") != "email_exists":
            raise AppError(422, "INVITE_REJECTED", "No fue posible enviar la invitación a ese correo.")
        # La cuenta ya existe y está confirmada: se concilia y se envía un enlace de acceso.
        user_id = self._find(email)
        self._request("POST", "/recover", params={"redirect_to": self._redirect}, json={"email": email})
        return user_id

    def _find(self, email: str) -> uuid.UUID:
        for page in range(1, 51):
            response = self._request("GET", "/admin/users", params={"page": page, "per_page": 200})
            users = response.json().get("users", [])
            for user in users:
                if str(user.get("email", "")).lower() == email:
                    return uuid.UUID(user["id"])
            if len(users) < 200:
                break
        raise AppError(422, "INVITE_REJECTED", "No fue posible conciliar la cuenta existente.")

    def get_email(self, user_id: uuid.UUID) -> str | None:
        response = self._request("GET", f"/admin/users/{user_id}")
        return str(response.json()["email"]).lower() if response.status_code == 200 else None


@lru_cache
def get_auth_admin() -> AuthAdmin:
    return SupabaseAuthAdmin(get_settings())
