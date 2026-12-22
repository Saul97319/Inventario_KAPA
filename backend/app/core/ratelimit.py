import threading
import time
from collections import deque

from app.core.errors import AppError


class RateLimiter:
    """Ventana deslizante en memoria. Válido para un solo proceso (ver ADR 0001)."""

    def __init__(self) -> None:
        self._hits: dict[str, deque[float]] = {}
        self._lock = threading.Lock()

    def _prune(self, key: str, window: float, now: float) -> deque[float]:
        hits = self._hits.setdefault(key, deque())
        while hits and hits[0] <= now - window:
            hits.popleft()
        return hits

    def check(self, key: str, limit: int, window: float = 60.0) -> None:
        now = time.monotonic()
        with self._lock:
            if len(self._hits) > 10_000:
                self._hits = {k: v for k, v in self._hits.items() if v and v[-1] > now - 3600}
            hits = self._prune(key, window, now)
            if len(hits) >= limit:
                raise AppError(429, "RATE_LIMITED", "Demasiadas solicitudes. Espera un momento.")
            hits.append(now)

    def is_blocked(self, key: str, limit: int, window: float = 60.0) -> bool:
        with self._lock:
            return len(self._prune(key, window, time.monotonic())) >= limit

    def hit(self, key: str) -> None:
        with self._lock:
            self._hits.setdefault(key, deque()).append(time.monotonic())

    def reset(self) -> None:
        with self._lock:
            self._hits.clear()


limiter = RateLimiter()
