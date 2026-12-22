"""Integración con Supabase real (stack local): Auth, Storage y aislamiento de la Data API.

Requiere `npx supabase start` y backend/.env. Se omite, con aviso, si el stack no está disponible.
"""

import io
import time
import uuid
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import httpx
import jwt
import pytest
from dotenv import dotenv_values
from PIL import Image

from app.core.config import Settings
from app.core.errors import AppError
from app.modules.auth.verifier import JwksVerifier, RemoteVerifier
from app.modules.catalog.storage import SupabaseImageStore, process_image
from app.modules.users.supabase_admin import SupabaseAuthAdmin

pytestmark = pytest.mark.supabase
ENV = {k.lower(): v for k, v in dotenv_values(Path(__file__).parents[1] / ".env").items()}


@pytest.fixture(scope="module")
def settings() -> Settings:
    url = ENV.get("supabase_url") or ""
    if "127.0.0.1" not in url and "localhost" not in url:
        pytest.skip("backend/.env no apunta a un Supabase local")
    try:
        httpx.get(f"{url}/auth/v1/health", timeout=3)
    except httpx.HTTPError:
        pytest.skip("El stack local de Supabase no está en ejecución")
    return Settings(**ENV)  # type: ignore[arg-type]


@pytest.fixture(scope="module")
def session(settings: Settings) -> Iterator[dict[str, Any]]:
    """Cuenta desechable con sesión iniciada mediante correo y contraseña."""
    key = settings.supabase_secret_key.get_secret_value()  # type: ignore[union-attr]
    admin = {"apikey": key, "Authorization": f"Bearer {key}"}
    base = f"{settings.supabase_url}/auth/v1"
    email, password = f"live-{uuid.uuid4().hex}@example.test", uuid.uuid4().hex
    body = {"email": email, "password": password, "email_confirm": True}
    user = httpx.post(f"{base}/admin/users", headers=admin, json=body).json()
    login = httpx.post(
        f"{base}/token",
        params={"grant_type": "password"},
        headers={"apikey": settings.supabase_publishable_key},
        json={"email": email, "password": password},
    )
    assert login.status_code == 200, login.text
    yield {
        "id": user["id"],
        "email": email,
        "token": login.json()["access_token"],
        "admin": admin,
        "base": base,
    }
    httpx.delete(f"{base}/admin/users/{user['id']}", headers=admin)


@pytest.mark.parametrize("verifier", [RemoteVerifier, JwksVerifier])
def test_real_tokens(settings: Settings, session: dict[str, Any], verifier: Any) -> None:
    check = verifier(settings)
    identity = check.verify(session["token"])
    assert str(identity.user_id) == session["id"]
    header, payload, signature = session["token"].split(".")
    claims = jwt.decode(session["token"], options={"verify_signature": False})
    forged = jwt.encode({**claims, "sub": str(uuid.uuid4())}, "x" * 32, algorithm="HS256")
    unsigned = jwt.encode(claims, None, algorithm="none")
    flipped = ("A" if signature[0] != "A" else "B") + signature[1:]
    for bad in (
        forged,
        unsigned,
        f"{header}.{payload}.{flipped}",
        "basura",
        settings.supabase_publishable_key,
    ):
        with pytest.raises(AppError) as caught:
            check.verify(bad)
        assert caught.value.status == 401


def test_auth_down_fails_closed(settings: Settings, session: dict[str, Any]) -> None:
    down = settings.model_copy(update={"supabase_url": "http://127.0.0.1:9", "request_timeout_seconds": 1.0})
    for verifier in (RemoteVerifier(down), JwksVerifier(down)):
        with pytest.raises(AppError) as caught:
            verifier.verify(session["token"])
        assert caught.value.status == 503


def test_public_signup_is_disabled(settings: Settings) -> None:
    response = httpx.post(
        f"{settings.supabase_url}/auth/v1/signup",
        headers={"apikey": settings.supabase_publishable_key},
        json={"email": f"{uuid.uuid4().hex}@example.test", "password": uuid.uuid4().hex},
    )
    assert response.status_code in (400, 403, 422)


def test_invite_and_reconcile(settings: Settings, session: dict[str, Any]) -> None:  # CA-003
    admin = SupabaseAuthAdmin(settings)
    email = f"invite-{uuid.uuid4().hex}@example.test"
    user_id = admin.invite(email, "Invitado")
    try:
        assert admin.get_email(user_id) == email
        # Cuenta Auth existente sin perfil: la invitación repetida devuelve el mismo UUID.
        assert str(admin.invite(session["email"], "Existente")) == session["id"]
        assert admin.get_email(uuid.uuid4()) is None
    finally:
        httpx.delete(f"{session['base']}/admin/users/{user_id}", headers=session["admin"])


def test_private_storage(settings: Settings) -> None:  # CA-035
    store = SupabaseImageStore(settings)
    out = io.BytesIO()
    Image.new("RGB", (50, 50), "teal").save(out, "PNG")
    key = store.upload(process_image(out.getvalue(), settings))
    bucket = f"{settings.supabase_url}/storage/v1/object"
    anon = {"apikey": settings.supabase_publishable_key}
    try:
        url = store.signed_urls([key])[key]
        ok = httpx.get(url)
        assert (ok.status_code, ok.headers["content-type"]) == (200, "image/webp")
        assert httpx.get(url[:-4] + "AAAA").status_code >= 400
        assert httpx.get(f"{bucket}/public/{settings.supabase_storage_bucket}/{key}").status_code >= 400
        assert (
            httpx.get(f"{bucket}/{settings.supabase_storage_bucket}/{key}", headers=anon).status_code >= 400
        )
        upload = httpx.post(f"{bucket}/{settings.supabase_storage_bucket}/x.webp", headers=anon, content=b"x")
        assert upload.status_code >= 400
    finally:
        store.delete(key)
    time.sleep(0.2)
    assert httpx.get(url).status_code >= 400


def test_data_api_cannot_reach_business_schema(settings: Settings, session: dict[str, Any]) -> None:  # CA-047
    rest = f"{settings.supabase_url}/rest/v1"
    key = {"apikey": settings.supabase_publishable_key}
    for headers in (key, {**key, "Authorization": f"Bearer {session['token']}"}):
        for table in ("profiles", "consumable_units", "audit_events"):
            assert httpx.get(f"{rest}/{table}", headers=headers).status_code >= 400
            scoped = {**headers, "Accept-Profile": "inventory_app"}
            assert httpx.get(f"{rest}/{table}", headers=scoped).status_code >= 400
