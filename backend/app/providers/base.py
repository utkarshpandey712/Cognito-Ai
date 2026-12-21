"""Provider-independent AI interface. Add a new model vendor = add one subclass + register it."""
import json
from abc import ABC, abstractmethod
from collections.abc import AsyncIterator
from dataclasses import dataclass
from typing import Literal

import httpx

from app.core.logging import redact

Role = Literal["user", "assistant"]


@dataclass(frozen=True)
class ChatMessage:
    role: Role
    content: str


@dataclass(frozen=True)
class ModelInfo:
    id: str
    label: str


@dataclass
class Usage:
    input_tokens: int = 0
    output_tokens: int = 0


@dataclass
class StreamChunk:
    delta: str = ""
    usage: Usage | None = None
    finish_reason: str | None = None


class ProviderError(Exception):
    """Safe-to-show error. `message` never contains secrets."""

    def __init__(self, provider: str, code: str, message: str, retryable: bool = False):
        super().__init__(message)
        self.provider, self.code, self.message, self.retryable = provider, code, message, retryable


def _extract_message(body: bytes) -> str:
    try:
        j = json.loads(body)
        if isinstance(j, list) and j:
            j = j[0]
        err = j.get("error") if isinstance(j, dict) else None
        if isinstance(err, dict):
            return str(err.get("message", ""))
        if isinstance(err, str):
            return err
    except Exception:
        pass
    return ""


def error_from_response(provider: str, label: str, status: int, body: bytes) -> ProviderError:
    msg = _extract_message(body)
    if status in (401, 403) or (status == 400 and "api key" in msg.lower()):
        return ProviderError(provider, "provider_auth", f"{label} rejected the API key or access is not permitted.")
    if status == 404:
        return ProviderError(provider, "provider_model_not_found", f"{label} could not find that model for this key.")
    if status == 429:
        return ProviderError(provider, "provider_rate_limited", f"{label} rate limit or quota reached. Try again shortly.", True)
    if status >= 500:
        return ProviderError(provider, "provider_unavailable", f"{label} is temporarily unavailable.", True)
    if status == 400:
        return ProviderError(provider, "provider_bad_request", f"{label} rejected the request: {redact(msg)[:300] or 'bad request'}")
    return ProviderError(provider, "provider_error", f"{label} returned an unexpected error ({status}).")


async def iter_sse(resp: httpx.Response) -> AsyncIterator[tuple[str, str]]:
    """Minimal Server-Sent Events parser yielding (event, data)."""
    event, data = "message", []
    async for line in resp.aiter_lines():
        if line == "":
            if data:
                yield event, "\n".join(data)
            event, data = "message", []
        elif line.startswith(":"):
            continue
        else:
            name, _, value = line.partition(":")
            value = value[1:] if value.startswith(" ") else value
            if name == "event":
                event = value
            elif name == "data":
                data.append(value)
    if data:
        yield event, "\n".join(data)


class BaseProvider(ABC):
    name: str
    label: str

    def __init__(self, api_key: str, client: httpx.AsyncClient, max_output_tokens: int = 4096):
        self._key, self.client, self.max_output_tokens = api_key, client, max_output_tokens

    @property
    def configured(self) -> bool:
        return bool(self._key)

    # ---- public API (wraps network failures into ProviderError) ----
    async def list_models(self) -> list[ModelInfo]:
        try:
            return await self._list_models()
        except httpx.TimeoutException as e:
            raise ProviderError(self.name, "provider_timeout", f"{self.label} took too long to respond.", True) from e
        except httpx.TransportError as e:
            raise ProviderError(self.name, "provider_unreachable", f"Could not reach {self.label}.", True) from e

    async def stream(self, model: str, messages: list[ChatMessage], system: str | None = None) -> AsyncIterator[StreamChunk]:
        try:
            async for chunk in self._stream(model, messages, system):
                yield chunk
        except httpx.TimeoutException as e:
            raise ProviderError(self.name, "provider_timeout", f"{self.label} took too long to respond.", True) from e
        except httpx.TransportError as e:
            raise ProviderError(self.name, "provider_unreachable", f"Could not reach {self.label}.", True) from e

    # ---- helpers ----
    async def _get_json(self, url: str, headers: dict, params: dict | None = None) -> dict:
        r = await self.client.get(url, headers=headers, params=params)
        if r.status_code >= 400:
            raise error_from_response(self.name, self.label, r.status_code, r.content)
        return r.json()

    def _loads(self, data: str) -> dict | None:
        try:
            obj = json.loads(data)
            return obj if isinstance(obj, dict) else None
        except json.JSONDecodeError:
            return None

    # ---- implemented per vendor ----
    @abstractmethod
    async def _list_models(self) -> list[ModelInfo]: ...

    @abstractmethod
    def _stream(self, model: str, messages: list[ChatMessage], system: str | None) -> AsyncIterator[StreamChunk]: ...
