import logging
import re
import time
import uuid

from starlette.datastructures import Headers, MutableHeaders
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.core.context import request_id_var
from app.core.errors import envelope

log = logging.getLogger("app.access")
_REQUEST_ID = re.compile(r"[A-Za-z0-9-]{8,64}")


class _BodyTooLarge(Exception):
    pass


class RequestContextMiddleware:
    """Identificador de solicitud, cabeceras de seguridad, límite de cuerpo y log de acceso."""

    def __init__(self, app: ASGIApp, max_body: int, max_upload: int) -> None:
        self.app = app
        self.max_body = max_body
        self.max_upload = max_upload + 64_000  # margen para el sobre multipart

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        headers = Headers(scope=scope)
        incoming = headers.get("x-request-id", "")
        request_id = incoming if _REQUEST_ID.fullmatch(incoming) else str(uuid.uuid4())
        token = request_id_var.set(request_id)
        started = time.perf_counter()
        status = 500
        response_started = False
        limit = self.max_upload if scope["path"].endswith("/image") else self.max_body
        received = 0

        async def limited_receive() -> Message:
            nonlocal received
            message = await receive()
            if message["type"] == "http.request":
                received += len(message.get("body", b""))
                if received > limit:
                    raise _BodyTooLarge
            return message

        async def wrapped_send(message: Message) -> None:
            nonlocal status, response_started
            if message["type"] == "http.response.start":
                response_started = True
                status = message["status"]
                out = MutableHeaders(scope=message)
                out["X-Request-ID"] = request_id
                out["X-Content-Type-Options"] = "nosniff"
                out["Referrer-Policy"] = "no-referrer"
                out["X-Frame-Options"] = "DENY"
                out.setdefault("Cache-Control", "no-store")
            await send(message)

        async def too_large() -> None:
            response = envelope(413, "PAYLOAD_TOO_LARGE", "El contenido enviado supera el tamaño permitido.")
            await response(scope, receive, wrapped_send)

        try:
            declared = headers.get("content-length", "0")
            if declared.isdigit() and int(declared) > limit:
                await too_large()
            else:
                try:
                    await self.app(scope, limited_receive, wrapped_send)
                except _BodyTooLarge:
                    if response_started:
                        raise
                    await too_large()
        finally:
            route = scope.get("route")
            log.info(
                "request",
                extra={
                    "method": scope["method"],
                    # Plantilla de ruta, no la URL: así no se registran series ni búsquedas.
                    "route": getattr(route, "path", "unmatched"),
                    "status": status,
                    "latency_ms": round((time.perf_counter() - started) * 1000, 1),
                },
            )
            request_id_var.reset(token)
