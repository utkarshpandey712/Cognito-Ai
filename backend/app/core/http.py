from functools import lru_cache

import httpx

from app.core.config import get_settings


@lru_cache
def get_http_client() -> httpx.AsyncClient:
    """One shared connection pool for all provider calls."""
    s = get_settings()
    return httpx.AsyncClient(
        timeout=httpx.Timeout(10.0, read=float(s.provider_read_timeout_seconds)),
        follow_redirects=False,
    )


async def close_http_client() -> None:
    if get_http_client.cache_info().currsize:
        await get_http_client().aclose()
        get_http_client.cache_clear()
