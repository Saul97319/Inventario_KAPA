import logging
from typing import Any

from fastapi import FastAPI, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy.exc import IntegrityError, InterfaceError, OperationalError
from sqlalchemy.exc import TimeoutError as PoolTimeout
from starlette.exceptions import HTTPException

from app.core.context import request_id_var

log = logging.getLogger("app.errors")


class AppError(Exception):
    def __init__(
        self,
        status: int,
        code: str,
        message: str,
        *,
        field_errors: dict[str, str] | None = None,
        details: dict[str, Any] | None = None,
    ) -> None:
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message
        self.field_errors = field_errors
        self.details = details


def not_found(what: str, code: str = "NOT_FOUND") -> AppError:
    return AppError(404, code, f"{what} no existe o ya no está disponible.")


def conflict(code: str, message: str, **details: Any) -> AppError:
    return AppError(409, code, message, details=details or None)


def invalid(code: str, message: str, field: str | None = None, **details: Any) -> AppError:
    return AppError(
        422, code, message, field_errors={field: message} if field else None, details=details or None
    )


_CONSTRAINTS = {
    "uq_consumable_units_serial_number": (
        "SERIAL_ALREADY_EXISTS",
        "Una de las series acaba de ser registrada por otra persona. Revisa la lista.",
    ),
    "uq_consumables_brand_part_number": (
        "PART_NUMBER_EXISTS",
        "Ya existe una referencia con ese número de parte.",
    ),
    "uq_printer_models_brand_model": ("PRINTER_MODEL_EXISTS", "Ya existe ese modelo."),
    "uq_locations_code": ("LOCATION_CODE_EXISTS", "Ya existe una ubicación con ese código."),
    "uq_profiles_email_lower": ("USER_EXISTS", "Ya existe un usuario con ese correo."),
    "uq_movements_reversal_of_id": ("ALREADY_REVERSED", "El movimiento ya fue revertido."),
}


def integrity_to_app_error(exc: IntegrityError) -> AppError:
    name = getattr(getattr(exc.orig, "diag", None), "constraint_name", None)
    code, message = _CONSTRAINTS.get(
        name or "", ("DATA_CONFLICT", "La operación entra en conflicto con otros datos.")
    )
    return conflict(code, message)


def envelope(status: int, code: str, message: str, **extra: Any) -> JSONResponse:
    body = {"code": code, "message": message, "request_id": request_id_var.get()}
    body.update({k: v for k, v in extra.items() if v is not None})
    headers = {"WWW-Authenticate": "Bearer"} if status == 401 else None
    return JSONResponse(jsonable_encoder(body), status_code=status, headers=headers)


_VALIDATION = {
    "missing": "Este campo es obligatorio.",
    "string_too_short": "El texto es demasiado corto.",
    "string_too_long": "El texto es demasiado largo.",
    "uuid_parsing": "El identificador no es válido.",
    "enum": "La opción no es válida.",
    "literal_error": "La opción no es válida.",
    "extra_forbidden": "Este campo no está permitido.",
    "greater_than_equal": "El valor es menor que el permitido.",
    "greater_than": "El valor es menor que el permitido.",
    "less_than_equal": "El valor es mayor que el permitido.",
    "too_long": "Hay demasiados elementos.",
    "too_short": "Faltan elementos.",
}

_HTTP = {
    404: ("NOT_FOUND", "El recurso solicitado no existe."),
    405: ("METHOD_NOT_ALLOWED", "Operación no permitida."),
}


def install_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(AppError)
    def _app(_: Request, exc: AppError) -> JSONResponse:
        return envelope(exc.status, exc.code, exc.message, field_errors=exc.field_errors, details=exc.details)

    @app.exception_handler(RequestValidationError)
    def _validation(_: Request, exc: RequestValidationError) -> JSONResponse:
        fields: dict[str, str] = {}
        for err in exc.errors():
            loc = ".".join(str(p) for p in err["loc"] if p not in ("body", "query", "path", "header"))
            custom = err["msg"].removeprefix("Value error, ") if err["type"] == "value_error" else None
            fields[loc or "body"] = custom or _VALIDATION.get(err["type"], "El valor no es válido.")
        return envelope(422, "VALIDATION_ERROR", "Revisa los campos señalados.", field_errors=fields)

    @app.exception_handler(HTTPException)
    def _http(_: Request, exc: HTTPException) -> JSONResponse:
        code, message = _HTTP.get(exc.status_code, ("BAD_REQUEST", "La solicitud no es válida."))
        return envelope(exc.status_code, code, message)

    @app.exception_handler(IntegrityError)
    def _integrity(_: Request, exc: IntegrityError) -> JSONResponse:
        mapped = integrity_to_app_error(exc)
        return envelope(mapped.status, mapped.code, mapped.message)

    @app.exception_handler(OperationalError)
    @app.exception_handler(InterfaceError)
    @app.exception_handler(PoolTimeout)
    def _db(_: Request, exc: Exception) -> JSONResponse:
        log.error("database_unavailable", extra={"error_type": type(exc).__name__})
        return envelope(
            503, "DATABASE_UNAVAILABLE", "El servicio no está disponible por el momento. Intenta de nuevo."
        )

    @app.exception_handler(Exception)
    def _unexpected(_: Request, exc: Exception) -> JSONResponse:
        # El mensaje de la excepción puede contener datos: solo se registra el tipo y la traza.
        log.error("unhandled_error", extra={"error_type": type(exc).__name__}, exc_info=exc)
        return envelope(500, "INTERNAL_ERROR", "Ocurrió un error interno. Comparte el código de solicitud.")
