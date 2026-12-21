import asyncio
import time
from dataclasses import asdict
from functools import lru_cache

import httpx

from app.core.config import Settings, get_settings
from app.core.http import get_http_client
from app.providers.anthropic_provider import AnthropicProvider
from app.providers.base import BaseProvider, ModelInfo, ProviderError
from app.providers.gemini_provider import GeminiProvider
from app.providers.openai_provider import OpenAIProvider


class ProviderRegistry:
    def __init__(self, providers: dict[str, BaseProvider], settings: Settings):
        self._providers, self._settings = providers, settings
        self._cache: dict[str, tuple[float, list[ModelInfo]]] = {}

    def get(self, name: str) -> BaseProvider | None:
        return self._providers.get(name)

    async def models(self, name: str, force: bool = False) -> list[ModelInfo]:
        provider = self._providers[name]
        hit = self._cache.get(name)
        if hit and not force and time.monotonic() - hit[0] < self._settings.models_cache_seconds:
            return hit[1]
        models = await provider.list_models()  # failures are not cached
        self._cache[name] = (time.monotonic(), models)
        return models

    async def catalog(self, force: bool = False) -> list[dict]:
        async def one(p: BaseProvider) -> dict:
            item = {"id": p.name, "label": p.label, "configured": p.configured, "ok": False, "error": None,
                    "default_model": self._settings.default_model(p.name) or None, "models": []}
            if not p.configured:
                return item
            try:
                item["models"] = [asdict(m) for m in await self.models(p.name, force)]
                item["ok"] = True
            except ProviderError as e:
                item["error"] = e.code
            return item
        return list(await asyncio.gather(*(one(p) for p in self._providers.values())))


def build_registry(settings: Settings, client: httpx.AsyncClient) -> ProviderRegistry:
    k = settings.max_output_tokens
    providers: dict[str, BaseProvider] = {
        "openai": OpenAIProvider(settings.openai_api_key, client, k),
        "gemini": GeminiProvider(settings.gemini_api_key, client, k),
        "anthropic": AnthropicProvider(settings.anthropic_api_key, client, k),
    }
    return ProviderRegistry(providers, settings)


@lru_cache
def get_registry() -> ProviderRegistry:
    return build_registry(get_settings(), get_http_client())


def reset_registry() -> None:
    get_registry.cache_clear()
