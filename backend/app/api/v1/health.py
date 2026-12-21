import asyncio

from fastapi import APIRouter
from fastapi.responses import JSONResponse

from app import __version__
from app.core.config import get_settings
from app.services.health import check_db, check_redis

router = APIRouter(tags=["health"])


@router.get("/health")
async def liveness() -> dict:
    """Cheap liveness probe: no external calls. The frontend polls this."""
    s = get_settings()
    return {"status": "ok", "app": s.app_name, "version": __version__,
            "providers_configured": s.enabled_providers}


@router.get("/health/ready")
async def readiness() -> JSONResponse:
    """Readiness probe: verifies PostgreSQL and Redis. Returns 503 if either is down."""
    (db_ok, db_err), (redis_ok, redis_err) = await asyncio.gather(check_db(), check_redis())
    checks = {
        "database": {"ok": db_ok, **({"error": db_err} if db_err else {})},
        "redis": {"ok": redis_ok, **({"error": redis_err} if redis_err else {})},
    }
    ok = db_ok and redis_ok
    return JSONResponse({"status": "ready" if ok else "degraded", "checks": checks},
                        status_code=200 if ok else 503)
