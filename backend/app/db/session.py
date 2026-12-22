import random
import time
from collections.abc import Callable, Iterator
from functools import lru_cache
from typing import Annotated, Any

from fastapi import Depends
from sqlalchemy import Engine, create_engine, event
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import Settings, get_settings

_RETRYABLE = {"40P01", "40001"}  # interbloqueo y fallo de serialización


def build_engine(settings: Settings) -> Engine:
    engine = create_engine(
        settings.database_url.get_secret_value(),
        pool_size=settings.db_pool_size,
        max_overflow=settings.db_max_overflow,
        pool_timeout=5,
        pool_recycle=1800,
        pool_pre_ping=True,
        hide_parameters=True,
        connect_args={"connect_timeout": 5, "prepare_threshold": None},
    )

    @event.listens_for(engine, "connect")
    def _timeouts(dbapi_connection: Any, _: Any) -> None:
        with dbapi_connection.cursor() as cur:
            cur.execute(f"SET statement_timeout = {int(settings.db_statement_timeout_ms)}")
            cur.execute(f"SET lock_timeout = {int(settings.db_lock_timeout_ms)}")
            cur.execute("SET timezone = 'UTC'")
        dbapi_connection.commit()

    return engine


@lru_cache
def get_engine() -> Engine:
    return build_engine(get_settings())


@lru_cache
def get_sessionmaker() -> sessionmaker[Session]:
    return sessionmaker(get_engine(), expire_on_commit=False)


SessionFactory = sessionmaker[Session]


def session_factory() -> SessionFactory:
    return get_sessionmaker()


FactoryDep = Annotated[SessionFactory, Depends(session_factory)]


def read_session(factory: FactoryDep) -> Iterator[Session]:
    with factory() as session:
        yield session


ReadSession = Annotated[Session, Depends(read_session)]


def run_transaction[T](factory: SessionFactory, work: Callable[[Session], T], attempts: int = 3) -> T:
    """Ejecuta `work` en una transacción; reintenta solo interbloqueos, que PostgreSQL ya revirtió."""
    for attempt in range(1, attempts + 1):
        try:
            with factory() as session, session.begin():
                return work(session)
        except OperationalError as exc:
            if getattr(exc.orig, "sqlstate", None) not in _RETRYABLE or attempt == attempts:
                raise
            time.sleep(0.05 * attempt + random.random() * 0.05)  # noqa: S311
    raise RuntimeError("unreachable")
