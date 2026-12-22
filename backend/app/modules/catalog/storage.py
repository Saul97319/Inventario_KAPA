import io
import logging
import threading
import time
import uuid
from functools import lru_cache
from typing import Protocol

import httpx
from PIL import Image, ImageOps, UnidentifiedImageError

from app.core.config import Settings, get_settings
from app.core.errors import AppError, invalid

log = logging.getLogger("app.storage")
_FORMATS = {"JPEG", "PNG", "WEBP"}
_MAX_SIDE = 1200


def process_image(data: bytes, settings: Settings) -> bytes:
    """Valida el contenido real y lo recodifica a WebP, lo que elimina metadatos (EXIF, GPS)."""
    if len(data) > settings.max_image_bytes:
        limit = settings.max_image_bytes // (1024 * 1024)
        raise AppError(413, "IMAGE_TOO_LARGE", f"La imagen supera el máximo de {limit} MB.")
    try:
        with Image.open(io.BytesIO(data), formats=sorted(_FORMATS)) as image:
            if image.width * image.height > settings.max_image_pixels:
                raise invalid("IMAGE_TOO_LARGE", "Las dimensiones de la imagen son excesivas.", "file")
            image.load()
            fixed = ImageOps.exif_transpose(image).convert("RGB")
            fixed.thumbnail((_MAX_SIDE, _MAX_SIDE))
            out = io.BytesIO()
            fixed.save(out, "WEBP", quality=85)
            return out.getvalue()
    except (UnidentifiedImageError, OSError, SyntaxError, ValueError, Image.DecompressionBombError):
        raise invalid(
            "INVALID_IMAGE", "El archivo no es una imagen JPEG, PNG o WebP válida.", "file"
        ) from None


class ImageStore(Protocol):
    def upload(self, data: bytes) -> str: ...
    def delete(self, key: str) -> None: ...
    def signed_urls(self, keys: list[str]) -> dict[str, str]: ...


def _unavailable() -> AppError:
    return AppError(503, "STORAGE_UNAVAILABLE", "El almacenamiento de imágenes no está disponible.")


class SupabaseImageStore:
    def __init__(self, settings: Settings) -> None:
        self._bucket = settings.supabase_storage_bucket
        self._public = f"{settings.browser_supabase_url}/storage/v1"
        self._ttl = settings.signed_url_seconds
        self._client: httpx.Client | None = None
        if settings.supabase_secret_key:
            key = settings.supabase_secret_key.get_secret_value()
            self._client = httpx.Client(
                base_url=f"{settings.supabase_url}/storage/v1",
                headers={"apikey": key, "Authorization": f"Bearer {key}"},
                timeout=settings.request_timeout_seconds,
            )
        self._cache: dict[str, tuple[float, str]] = {}
        self._lock = threading.Lock()

    def _http(self) -> httpx.Client:
        if self._client is None:
            raise _unavailable()
        return self._client

    def upload(self, data: bytes) -> str:
        key = f"{uuid.uuid4().hex}.webp"
        try:
            response = self._http().post(
                f"/object/{self._bucket}/{key}", content=data, headers={"Content-Type": "image/webp"}
            )
        except httpx.HTTPError:
            raise _unavailable() from None
        if response.status_code != 200:
            log.error("storage_upload_failed", extra={"status": response.status_code})
            raise _unavailable()
        return key

    def delete(self, key: str) -> None:
        """Mejor esfuerzo: un objeto huérfano no es accesible y se limpia después (docs/deployment.md)."""
        with self._lock:
            self._cache.pop(key, None)
        try:
            response = self._http().request("DELETE", f"/object/{self._bucket}", json={"prefixes": [key]})
            if response.status_code != 200:
                log.warning("storage_delete_failed", extra={"status": response.status_code})
        except (httpx.HTTPError, AppError):
            log.warning("storage_delete_failed")

    def signed_urls(self, keys: list[str]) -> dict[str, str]:
        """Si Storage falla, se omiten las imágenes; nunca se rompe la consulta de inventario."""
        now = time.time()
        with self._lock:
            found = {k: self._cache[k][1] for k in keys if k in self._cache and self._cache[k][0] > now}
        missing = sorted(set(keys) - found.keys())
        if not missing or self._client is None:
            return found
        try:
            response = self._client.post(
                f"/object/sign/{self._bucket}", json={"expiresIn": self._ttl, "paths": missing}
            )
            response.raise_for_status()
            entries = response.json()
        except (httpx.HTTPError, ValueError):
            log.warning("storage_sign_failed")
            return found
        with self._lock:
            if len(self._cache) > 2000:
                self._cache.clear()
            for entry in entries:
                if entry.get("signedURL"):
                    url = self._public + entry["signedURL"]
                    found[entry["path"]] = url
                    self._cache[entry["path"]] = (now + self._ttl / 2, url)
        return found


@lru_cache
def get_image_store() -> ImageStore:
    return SupabaseImageStore(get_settings())
