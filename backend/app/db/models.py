"""Registra todos los modelos en Base.metadata (para Alembic y las relaciones)."""

from app.modules.audit.models import AuditEvent
from app.modules.catalog.models import Consumable, ConsumableCompatibility, ConsumableType, PrinterModel
from app.modules.inventory.models import ConsumableUnit
from app.modules.locations.models import Location
from app.modules.movements.models import Movement, MovementItem
from app.modules.users.models import Profile

__all__ = [
    "AuditEvent",
    "Consumable",
    "ConsumableCompatibility",
    "ConsumableType",
    "ConsumableUnit",
    "Location",
    "Movement",
    "MovementItem",
    "PrinterModel",
    "Profile",
]
