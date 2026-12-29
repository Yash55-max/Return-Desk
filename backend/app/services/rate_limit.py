from __future__ import annotations
from collections import defaultdict, deque
import math
from threading import Lock
import time
from typing import Optional
from fastapi import Request
from fastapi.responses import JSONResponse


class SlidingWindowRateLimiter:
    """Thread-safe in-memory sliding-window rate limiter."""

    def __init__(self) -> None:
        self._buckets: dict[str, deque[float]] = defaultdict(deque)
        self._lock = Lock()

    def check(self, key: str, limit: int, window_seconds: int) -> tuple[bool, int, int]:
        """Returns (allowed, remaining, retry_after_seconds)."""
        now = time.monotonic()
        cutoff = now - window_seconds
        with self._lock:
            q = self._buckets[key]
            while q and q[0] <= cutoff:
                q.popleft()
            if len(q) >= limit:
                retry_after = max(1, math.ceil(window_seconds - (now - q[0])))
                return False, 0, retry_after
            q.append(now)
            remaining = max(0, limit - len(q))
            return True, remaining, 0

    def reset(self) -> None:
        with self._lock:
            self._buckets.clear()


rate_limiter = SlidingWindowRateLimiter()


def client_ip(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for", "").strip()
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


def enforce_rate_limit(
    *,
    bucket: str,
    subject: str,
    limit: int,
    window_seconds: int,
    label: str = "this action",
) -> Optional[JSONResponse]:
    """Return a 429 JSONResponse when rate limit is exceeded, else None."""
    allowed, remaining, retry_after = rate_limiter.check(
        f"{bucket}:{subject}",
        limit=limit,
        window_seconds=window_seconds,
    )
    if allowed:
        return None
    return JSONResponse(
        status_code=429,
        headers={
            "Retry-After": str(retry_after),
            "X-RateLimit-Limit": str(limit),
            "X-RateLimit-Remaining": str(remaining),
        },
        content={
            "error": f"Too many requests for {label}. Please wait {retry_after} second{'s' if retry_after != 1 else ''} and try again.",
            "code": "RATE_LIMITED",
            "retryAfterSeconds": retry_after,
        },
    )
