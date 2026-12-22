from datetime import UTC, date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from app.core.errors import invalid


def day_range(start: date | None, end: date | None, tz: ZoneInfo) -> tuple[datetime | None, datetime | None]:
    """Convierte fechas locales inclusivas en un intervalo UTC semiabierto [inicio, fin)."""
    if start and end and start > end:
        raise invalid("INVALID_RANGE", "La fecha inicial es posterior a la final.", "date_from")
    lower = datetime.combine(start, time.min, tz).astimezone(UTC) if start else None
    upper = datetime.combine(end + timedelta(days=1), time.min, tz).astimezone(UTC) if end else None
    return lower, upper


def format_local(value: datetime, tz: ZoneInfo) -> str:
    return value.astimezone(tz).strftime("%d/%m/%Y %H:%M:%S")
