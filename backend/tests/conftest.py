"""Pruebas de integración contra PostgreSQL real, con las migraciones reales y el rol de ejecución.

Cada worker de pytest-xdist usa su propia base desechable. Solo se acepta un servidor local.
"""

import os
import subprocess
import sys
import uuid
from collections.abc import Callable, Iterator
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

import psycopg
import pytest

ADMIN_URL = os.environ.get(
    "TEST_ADMIN_DATABASE_URL", "postgresql://postgres:postgres@127.0.0.1:54322/postgres"
)
if urlsplit(ADMIN_URL).hostname not in {"127.0.0.1", "localhost", "postgres-test"}:
    raise RuntimeError("Las pruebas solo se ejecutan contra un PostgreSQL local desechable.")

DB_NAME = f"inventario_test_{os.environ.get('PYTEST_XDIST_WORKER', 'main')}"
_parts = urlsplit(ADMIN_URL)
_host = f"{_parts.hostname}:{_parts.port or 5432}"
TEST_ADMIN_URL = f"postgresql://{_parts.username}:{_parts.password}@{_host}/{DB_NAME}"
RUNTIME_PASSWORD = os.environ.get("TEST_RUNTIME_PASSWORD", "solo-local")

os.environ.update(
    APP_ENV="test",
    DATABASE_URL=f"postgresql://inventory_runtime:{RUNTIME_PASSWORD}@{_host}/{DB_NAME}",
    SUPABASE_URL="http://supabase.invalid",
    SUPABASE_PUBLISHABLE_KEY="test",
    SUPABASE_SECRET_KEY="",
    ALLOWED_ORIGINS="http://localhost:5173",
    MUTATIONS_PER_MINUTE="10000",
    DB_POOL_SIZE="10",
)

from fastapi.testclient import TestClient  # noqa: E402

from app.core.errors import AppError  # noqa: E402
from app.core.ratelimit import limiter  # noqa: E402
from app.main import create_app  # noqa: E402
from app.modules.auth.verifier import Identity, get_verifier  # noqa: E402
from app.modules.catalog.storage import get_image_store  # noqa: E402
from app.modules.users.supabase_admin import get_auth_admin  # noqa: E402

BACKEND = Path(__file__).resolve().parents[1]
TABLES = (
    "audit_events, movement_items, movements, consumable_units, consumable_compatibilities, "
    "consumables, printer_models, locations, profiles"
)


def migrate(url: str, *args: str) -> None:
    result = subprocess.run(
        [sys.executable, "-m", "alembic", *args],
        cwd=BACKEND,
        env={**os.environ, "MIGRATION_DATABASE_URL": url},
        capture_output=True,
        text=True,
        check=False,
    )
    assert result.returncode == 0, result.stderr


@pytest.fixture(scope="session")
def admin_db() -> Iterator[psycopg.Connection[Any]]:
    with psycopg.connect(ADMIN_URL, autocommit=True) as root:
        root.execute(f"DROP DATABASE IF EXISTS {DB_NAME} WITH (FORCE)")
        root.execute(f"CREATE DATABASE {DB_NAME}")
        migrate(TEST_ADMIN_URL, "upgrade", "head")
        with psycopg.connect(TEST_ADMIN_URL, autocommit=True) as conn:
            conn.execute("SET search_path = inventory_app")
            yield conn
        root.execute(f"DROP DATABASE IF EXISTS {DB_NAME} WITH (FORCE)")


class FakeVerifier:
    """El token de prueba es el UUID del usuario. La verificación real se prueba aparte."""

    def verify(self, token: str) -> Identity:
        try:
            return Identity(uuid.UUID(token), None, token)
        except ValueError:
            raise AppError(401, "UNAUTHENTICATED", "Token inválido") from None


class FakeStore:
    def __init__(self) -> None:
        self.objects: dict[str, bytes] = {}

    def upload(self, data: bytes) -> str:
        key = f"{uuid.uuid4().hex}.webp"
        self.objects[key] = data
        return key

    def delete(self, key: str) -> None:
        self.objects.pop(key, None)

    def signed_urls(self, keys: list[str]) -> dict[str, str]:
        return {k: f"https://signed.invalid/{k}" for k in keys}


class FakeAuthAdmin:
    def __init__(self) -> None:
        self.accounts: dict[str, uuid.UUID] = {}

    def invite(self, email: str, display_name: str) -> uuid.UUID:
        return self.accounts.setdefault(email, uuid.uuid4())

    def get_email(self, user_id: uuid.UUID) -> str | None:
        return next((e for e, i in self.accounts.items() if i == user_id), None)


class Api:
    """Cliente autenticado con atajos de dominio."""

    def __init__(self, client: TestClient, user_id: uuid.UUID, name: str) -> None:
        self.client = client
        self.id = user_id
        self.name = name
        self.headers = {"Authorization": f"Bearer {user_id}"}

    def request(self, method: str, path: str, **kw: Any) -> Any:
        headers = {**self.headers, **kw.pop("headers", {})}
        return self.client.request(method, f"/api/v1{path}", headers=headers, **kw)

    def get(self, path: str, **params: Any) -> Any:
        return self.request("GET", path, params=params)

    def post(self, path: str, body: Any = None, key: uuid.UUID | None = None) -> Any:
        return self.request("POST", path, json=body, headers={"Idempotency-Key": str(key or uuid.uuid4())})

    def patch(self, path: str, body: Any) -> Any:
        return self.request("PATCH", path, json=body)


class World:
    """Datos mínimos y ficticios para una prueba."""

    def __init__(self, client: TestClient, db: psycopg.Connection[Any]) -> None:
        self.client = client
        self.db = db
        self.admin = self.user("Admin Uno", "ADMIN")
        self.tech = self.user("Técnico A", "TECHNICIAN")
        self.tech_b = self.user("Técnico B", "TECHNICIAN")
        self.viewer = self.user("Consulta", "VIEWER")
        self.models = {
            m: self.ok(self.admin.post("/printer-models", {"model": m}))["id"]
            for m in ("MX632", "MS632", "MX822")
        }
        self.warehouse = self.location("ALM", "WAREHOUSE")
        self.x1 = self.location("X1", "BUILDING")
        self.x2 = self.location("X2", "BUILDING")
        self.toner = self.consumable("TEST-T1".replace("-", ""), "TONER", ["MX632", "MS632"], 2)
        self.drum = self.consumable("TESTD1", "IMAGING_UNIT", ["MX822"], 0)

    @staticmethod
    def ok(response: Any, status: int = 201) -> Any:
        assert response.status_code == status, response.text
        return response.json()

    def user(self, name: str, role: str, active: bool = True) -> Api:
        user_id = uuid.uuid4()
        self.db.execute(
            "INSERT INTO profiles (id, display_name, email, role, is_active) VALUES (%s,%s,%s,%s,%s)",
            (user_id, name, f"{user_id.hex}@example.test", role, active),
        )
        return Api(self.client, user_id, name)

    def location(self, code: str, kind: str, parent: str | None = None) -> str:
        body = {"code": code, "name": f"Lugar {code}", "type": kind, "parent_id": parent}
        return str(self.ok(self.admin.post("/locations", body))["id"])

    def consumable(self, part: str, kind: str, models: list[str], minimum: int) -> str:
        body = {
            "type_code": kind,
            "part_number": part,
            "name": f"Ficticio {part}",
            "minimum_stock": minimum,
            "printer_model_ids": [self.models[m] for m in models],
        }
        return str(self.ok(self.admin.post("/consumables", body))["id"])

    def receipt_body(self, serials: list[str], product: str | None = None) -> dict[str, Any]:
        return {
            "destination_location_id": self.warehouse,
            "items": [
                {"consumable_id": product or self.toner, "serial_number": s, "capture_method": "MANUAL"}
                for s in serials
            ],
        }

    def receive(self, *serials: str, product: str | None = None) -> dict[str, str]:
        """Devuelve {serie: unit_id}."""
        data = self.ok(self.tech.post("/movements/receipts", self.receipt_body(list(serials), product)))
        return {i["serial_number"]: i["unit_id"] for i in data["items"]}

    @staticmethod
    def items(units: dict[str, str]) -> list[dict[str, str]]:
        return [{"unit_id": u, "serial_number": s, "capture_method": "MANUAL"} for s, u in units.items()]

    def issue_body(self, units: dict[str, str], to: str | None = None, **extra: Any) -> dict[str, Any]:
        return {
            "destination_location_id": to or self.x1,
            "items": self.items(units),
            "reason": "Reposición",
            **extra,
        }

    def return_body(self, units: dict[str, str], condition: str = "GOOD") -> dict[str, Any]:
        return {
            "destination_location_id": self.warehouse,
            "items": self.items(units),
            "condition": condition,
            "reason": "No se utilizó",
        }

    def available(self, product: str | None = None) -> int:
        return int(self.ok(self.viewer.get(f"/consumables/{product or self.toner}"), 200)["available"])

    def unit(self, serial: str) -> Any:
        return self.ok(self.viewer.get(f"/inventory/units/by-serial/{serial}"), 200)

    def count(self, table: str, where: str = "true") -> int:
        row = self.db.execute(f"SELECT count(*) FROM {table} WHERE {where}").fetchone()
        assert row
        return int(row[0])


@pytest.fixture
def store() -> FakeStore:
    return FakeStore()


@pytest.fixture
def auth_admin() -> FakeAuthAdmin:
    return FakeAuthAdmin()


@pytest.fixture
def client(admin_db: Any, store: FakeStore, auth_admin: FakeAuthAdmin) -> Iterator[TestClient]:
    admin_db.execute(f"TRUNCATE {TABLES} RESTART IDENTITY CASCADE")
    limiter.reset()
    app = create_app()
    app.dependency_overrides[get_verifier] = FakeVerifier
    app.dependency_overrides[get_image_store] = lambda: store
    app.dependency_overrides[get_auth_admin] = lambda: auth_admin
    with TestClient(app, raise_server_exceptions=False) as test_client:
        yield test_client


@pytest.fixture
def w(client: TestClient, admin_db: Any) -> World:
    return World(client, admin_db)


@pytest.fixture
def parallel() -> Callable[..., list[Any]]:
    from concurrent.futures import ThreadPoolExecutor
    from threading import Barrier

    def run(*calls: Callable[[], Any]) -> list[Any]:
        barrier = Barrier(len(calls))

        def start(call: Callable[[], Any]) -> Any:
            barrier.wait()
            return call()

        with ThreadPoolExecutor(len(calls)) as pool:
            return list(pool.map(start, calls))

    return run
