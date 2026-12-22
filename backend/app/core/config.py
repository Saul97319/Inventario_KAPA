from functools import lru_cache
from typing import Literal
from urllib.parse import parse_qs, urlsplit
from zoneinfo import ZoneInfo

from pydantic import SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore", hide_input_in_errors=True)

    app_env: Literal["development", "test", "staging", "production"] = "development"
    app_name: str = "Inventario TI"
    app_base_url: str = "http://localhost:5173"
    app_timezone: str = "America/Mexico_City"
    log_level: str = "INFO"

    database_url: SecretStr
    db_pool_size: int = 5
    db_max_overflow: int = 5
    db_statement_timeout_ms: int = 10_000
    db_lock_timeout_ms: int = 5_000

    supabase_url: str
    # URL que ve el navegador; solo difiere de SUPABASE_URL cuando la API corre en Docker.
    supabase_public_url: str | None = None
    supabase_publishable_key: str
    supabase_secret_key: SecretStr | None = None
    supabase_storage_bucket: str = "catalog-images"
    auth_verify_mode: Literal["remote", "jwks"] = "remote"
    jwt_audience: str = "authenticated"

    allowed_origins: str = "http://localhost:5173"
    request_timeout_seconds: float = 10.0
    max_batch_size: int = 100
    max_body_bytes: int = 1_000_000
    max_image_bytes: int = 5 * 1024 * 1024
    max_image_pixels: int = 25_000_000
    max_export_rows: int = 10_000
    signed_url_seconds: int = 3600
    mutations_per_minute: int = 60
    issue_reason_required: bool = True

    @field_validator("database_url")
    @classmethod
    def _driver(cls, value: SecretStr) -> SecretStr:
        raw = value.get_secret_value()
        for prefix in ("postgresql://", "postgres://"):
            if raw.startswith(prefix):
                raw = "postgresql+psycopg://" + raw[len(prefix) :]
        if not raw.startswith("postgresql+psycopg://"):
            raise ValueError("DATABASE_URL debe ser una URL de PostgreSQL")
        return SecretStr(raw)

    @field_validator("supabase_url", "supabase_public_url", "app_base_url")
    @classmethod
    def _no_slash(cls, value: str | None) -> str | None:
        return value.rstrip("/") if value else None

    @field_validator("app_timezone")
    @classmethod
    def _timezone(cls, value: str) -> str:
        ZoneInfo(value)
        return value

    @model_validator(mode="after")
    def _production_rules(self) -> "Settings":
        if "*" in self.allowed_origins:
            raise ValueError("ALLOWED_ORIGINS no admite comodines")
        if self.app_env == "production":
            query = parse_qs(urlsplit(self.database_url.get_secret_value()).query)
            if query.get("sslmode", [""])[0] not in {"verify-full", "verify-ca"}:
                raise ValueError("En producción DATABASE_URL requiere sslmode=verify-full")
            for url in (self.supabase_url, self.app_base_url):
                if not url.startswith("https://"):
                    raise ValueError("En producción SUPABASE_URL y APP_BASE_URL requieren https")
        return self

    @property
    def origins(self) -> list[str]:
        return [o.strip().rstrip("/") for o in self.allowed_origins.split(",") if o.strip()]

    @property
    def tz(self) -> ZoneInfo:
        return ZoneInfo(self.app_timezone)

    @property
    def browser_supabase_url(self) -> str:
        return self.supabase_public_url or self.supabase_url


@lru_cache
def get_settings() -> Settings:
    return Settings()
