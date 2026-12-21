"""Fixed-window rate limiter backed by Redis.

Fails OPEN (request allowed, warning logged) if Redis is unreachable, so a Redis
outage does not take the whole API down. Behind a reverse proxy, run uvicorn with
--proxy-headers so request.client reflects the real client IP.
"""
import logging

from fastapi import Depends, Request

from app.core.errors import AppError
from app.core.redis import get_redis

log = logging.getLogger("app.ratelimit")


class RateLimiter:
    def __init__(self, limit: int, window_seconds: int = 60, scope: str = "default"):
        self.limit, self.window, self.scope = limit, window_seconds, scope

    async def __call__(self, request: Request, redis=Depends(get_redis)) -> None:
        ip = request.client.host if request.client else "unknown"
        key = f"rl:{self.scope}:{ip}"
        try:
            count = await redis.incr(key)
            if count == 1:
                await redis.expire(key, self.window)
            if count > self.limit:
                ttl = await redis.ttl(key)
                retry = str(ttl if isinstance(ttl, int) and ttl > 0 else self.window)
                raise AppError(429, "rate_limited", "Too many requests. Please slow down.",
                               headers={"Retry-After": retry})
        except AppError:
            raise
        except Exception as exc:  # Redis down etc.
            log.warning("Rate limiter unavailable (%s); allowing request", exc.__class__.__name__)
