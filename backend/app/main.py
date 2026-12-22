from fastapi import APIRouter, FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text

from app.core.config import get_settings
from app.core.errors import install_error_handlers
from app.core.logging import configure_logging
from app.core.middleware import RequestContextMiddleware
from app.db import models as _models  # noqa: F401
from app.db.session import FactoryDep
from app.modules.audit.router import router as audit_router
from app.modules.auth.router import router as auth_router
from app.modules.catalog.router import router as catalog_router
from app.modules.inventory.router import router as inventory_router
from app.modules.locations.router import router as locations_router
from app.modules.movements.router import router as movements_router
from app.modules.reporting.router import router as reporting_router
from app.modules.users.router import router as users_router


def create_app() -> FastAPI:
    settings = get_settings()
    configure_logging(settings.log_level)
    docs = settings.app_env != "production"
    app = FastAPI(
        title=f"{settings.app_name} API",
        version="0.1.0",
        openapi_url="/api/v1/openapi.json" if docs else None,
        docs_url="/api/v1/docs" if docs else None,
        redoc_url=None,
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.origins,
        allow_methods=["GET", "POST", "PATCH", "DELETE"],
        allow_headers=["Authorization", "Content-Type", "Idempotency-Key", "X-Request-ID"],
        expose_headers=["X-Request-ID", "Content-Disposition"],
    )
    app.add_middleware(
        RequestContextMiddleware, max_body=settings.max_body_bytes, max_upload=settings.max_image_bytes
    )
    install_error_handlers(app)

    api = APIRouter(prefix="/api/v1")
    for router in (
        auth_router,
        users_router,
        catalog_router,
        locations_router,
        inventory_router,
        movements_router,
        audit_router,
        reporting_router,
    ):
        api.include_router(router)
    app.include_router(api)

    @app.get("/healthz", tags=["Sistema"])
    def healthz() -> dict[str, str]:
        return {"status": "ok"}

    @app.get("/readyz", tags=["Sistema"])
    def readyz(factory: FactoryDep) -> dict[str, str]:
        with factory() as session:
            session.execute(text("SELECT 1"))
        return {"status": "ready"}

    return app
