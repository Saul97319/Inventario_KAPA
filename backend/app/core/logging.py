import json
import logging
import sys
import traceback
from datetime import UTC, datetime

from app.core.context import request_id_var

_EXTRA = ("error_type", "method", "route", "status", "latency_ms", "detail")


class JsonFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        entry: dict[str, object] = {
            "ts": datetime.now(UTC).isoformat(),
            "level": record.levelname,
            "service": "inventario-ti-api",
            "logger": record.name,
            "event": record.getMessage(),
            "request_id": request_id_var.get(),
        }
        for key in _EXTRA:
            if hasattr(record, key):
                entry[key] = getattr(record, key)
        if record.exc_info and record.exc_info[2]:
            # Marcos de la traza sin el texto de la excepción, que podría incluir parámetros SQL.
            frames = traceback.extract_tb(record.exc_info[2])
            entry["trace"] = [f"{f.filename}:{f.lineno} {f.name}" for f in frames[-12:]]
        return json.dumps(entry, ensure_ascii=False)


def configure_logging(level: str) -> None:
    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(JsonFormatter())
    root = logging.getLogger()
    root.handlers = [handler]
    root.setLevel(level.upper())
    # Estas bibliotecas registran URLs completas (podrían ser firmadas) y accesos duplicados.
    for name in ("httpx", "httpcore", "uvicorn.access"):
        logging.getLogger(name).setLevel(logging.WARNING)
