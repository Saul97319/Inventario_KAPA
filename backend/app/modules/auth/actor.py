import uuid
from dataclasses import dataclass
from enum import StrEnum


class Permission(StrEnum):
    READ = "READ"
    MOVE = "MOVE"
    ADJUST = "ADJUST"
    CATALOG_WRITE = "CATALOG_WRITE"
    LOCATION_WRITE = "LOCATION_WRITE"
    AUDIT_READ = "AUDIT_READ"
    EXPORT = "EXPORT"
    USERS_MANAGE = "USERS_MANAGE"


ROLE_PERMISSIONS: dict[str, frozenset[Permission]] = {
    "ADMIN": frozenset(Permission),
    "TECHNICIAN": frozenset({Permission.READ, Permission.MOVE, Permission.EXPORT}),
    "VIEWER": frozenset({Permission.READ}),
}


@dataclass(frozen=True)
class Actor:
    id: uuid.UUID
    name: str
    role: str

    def can(self, permission: Permission) -> bool:
        return permission in ROLE_PERMISSIONS.get(self.role, frozenset())
