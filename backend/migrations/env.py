import os

from alembic import context
from sqlalchemy import create_engine, text

import app.db.models  # noqa: F401
from app.db.base import SCHEMA, Base


def include_name(name: str | None, type_: str, _: object) -> bool:
    return name == SCHEMA if type_ == "schema" else True


def run() -> None:
    url = os.environ.get("MIGRATION_DATABASE_URL")
    if not url:
        raise SystemExit(
            "Falta MIGRATION_DATABASE_URL (credencial de migraciones, distinta de DATABASE_URL)."
        )
    for prefix in ("postgresql://", "postgres://"):
        if url.startswith(prefix):
            url = "postgresql+psycopg://" + url[len(prefix) :]
    engine = create_engine(url, hide_parameters=True, connect_args={"prepare_threshold": None})
    with engine.connect() as connection:
        # Alembic necesita el esquema para guardar su tabla de versiones.
        connection.execute(text(f"CREATE SCHEMA IF NOT EXISTS {SCHEMA}"))
        connection.commit()
        context.configure(
            connection=connection,
            target_metadata=Base.metadata,
            version_table_schema=SCHEMA,
            include_schemas=True,
            include_name=include_name,
        )
        with context.begin_transaction():
            context.run_migrations()
    engine.dispose()


run()
