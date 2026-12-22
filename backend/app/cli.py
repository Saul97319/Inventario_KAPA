"""Tareas administrativas: python -m app.cli --help"""

import argparse
import sys
import uuid

from sqlalchemy import select

from app.core.errors import AppError
from app.db import models as _models  # noqa: F401
from app.db.session import get_sessionmaker
from app.modules.audit import service as audit
from app.modules.catalog.models import Consumable, ConsumableCompatibility, ConsumableType, PrinterModel
from app.modules.locations.models import Location
from app.modules.users.models import Profile, Role
from app.modules.users.supabase_admin import get_auth_admin

MODELS = ("MX632", "MS632", "MX822")
BUILDINGS = ("XA", "XB", "XC", "XD", "X1", "X2", "X3", "X4", "X6")


def bootstrap_admin(user_id: uuid.UUID, name: str) -> str:
    email = get_auth_admin().get_email(user_id)
    if email is None:
        raise SystemExit("No existe una cuenta de Supabase Auth con ese UUID.")
    with get_sessionmaker()() as session, session.begin():
        if session.scalar(select(Profile.id).where(Profile.role == Role.ADMIN, Profile.is_active).limit(1)):
            raise SystemExit("Ya existe un administrador activo. Usa la pantalla Usuarios.")
        if session.get(Profile, user_id):
            raise SystemExit("Esa cuenta ya tiene un perfil.")
        session.add(Profile(id=user_id, display_name=name, email=email, role=Role.ADMIN))
        session.flush()
        audit.record(
            session,
            None,
            "USER_INVITED",
            "profile",
            entity_id=user_id,
            after={"display_name": name, "role": "ADMIN"},
            message="Alta del primer administrador por procedimiento de arranque",
        )
    return f"Administrador creado: {name}"


def seed(with_buildings: bool, with_reference: bool) -> str:
    """Idempotente. Nunca crea unidades ni existencias."""
    added: list[str] = []
    with get_sessionmaker()() as session, session.begin():
        existing = {m.model: m for m in session.scalars(select(PrinterModel))}
        for name in MODELS:
            if name not in existing:
                existing[name] = PrinterModel(brand="Lexmark", model=name)
                session.add(existing[name])
                added.append(name)
        codes = set(session.scalars(select(Location.code)))
        if "ALM-PRINCIPAL" not in codes:
            session.add(Location(code="ALM-PRINCIPAL", name="Almacén principal", type="WAREHOUSE"))
            added.append("ALM-PRINCIPAL")
        for code in BUILDINGS if with_buildings else ():
            if code not in codes:
                session.add(Location(code=code, name=f"Edificio {code}", type="BUILDING"))
                added.append(code)
        session.flush()
        if with_reference and not session.scalar(
            select(Consumable.id).where(Consumable.part_number == "66S4X00")
        ):
            toner = session.scalars(select(ConsumableType).where(ConsumableType.code == "TONER")).one()
            row = Consumable(
                type_id=toner.id,
                brand="Lexmark",
                part_number="66S4X00",
                name="Cartucho de tóner retornable 31K",
                rated_yield_pages=31000,
                is_return_program=True,
            )
            session.add(row)
            session.flush()
            session.add_all(
                ConsumableCompatibility(consumable_id=row.id, printer_model_id=existing[m].id)
                for m in ("MX632", "MS632")
            )
            added.append("66S4X00")
        if added:
            audit.record(
                session,
                None,
                "CATALOG_CREATED",
                "seed",
                after={"added": added},
                message="Carga inicial de catálogos",
            )
    return f"Agregados: {', '.join(added) or 'ninguno (ya existían)'}"


def main() -> None:
    parser = argparse.ArgumentParser(prog="python -m app.cli")
    commands = parser.add_subparsers(dest="command", required=True)
    admin = commands.add_parser("bootstrap-admin", help="Crea el primer ADMIN a partir de una cuenta Auth")
    admin.add_argument("--user-id", type=uuid.UUID, required=True)
    admin.add_argument("--name", required=True)
    seeds = commands.add_parser("seed", help="Modelos y almacén principal")
    seeds.add_argument("--with-buildings", action="store_true", help="Edificios sugeridos (validarlos antes)")
    seeds.add_argument(
        "--with-reference", action="store_true", help="Referencia verificada 66S4X00, sin stock"
    )
    args = parser.parse_args()
    try:
        if args.command == "bootstrap-admin":
            print(bootstrap_admin(args.user_id, args.name))
        else:
            print(seed(args.with_buildings, args.with_reference))
    except AppError as exc:
        sys.exit(exc.message)


if __name__ == "__main__":
    main()
