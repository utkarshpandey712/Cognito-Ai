from fastapi import APIRouter, Depends

from app.core.config import get_settings
from app.core.rate_limit import RateLimiter
from app.providers.registry import ProviderRegistry, get_registry

router = APIRouter(tags=["models"])


@router.get("/models", dependencies=[Depends(RateLimiter(get_settings().chat_rate_limit_per_minute * 3, 60, "models"))])
async def list_models(refresh: bool = False, registry: ProviderRegistry = Depends(get_registry)) -> dict:
    """Live model catalog per provider. Providers without an API key are listed as not configured."""
    return {"providers": await registry.catalog(force=refresh)}
