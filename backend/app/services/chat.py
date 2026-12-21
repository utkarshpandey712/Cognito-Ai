from collections.abc import AsyncIterator
from dataclasses import dataclass
import inspect
from typing import Any

from app.core.config import Settings
from app.providers.base import ChatMessage, ProviderError, StreamChunk
from app.providers.registry import ProviderRegistry


@dataclass
class Recorder:
    async def record_start(self, *args: Any, **kwargs: Any) -> None:
        return None

    async def record_done(self, *args: Any, **kwargs: Any) -> None:
        return None


_recorder = Recorder()


def get_recorder() -> Recorder:
    return _recorder


def normalize(messages: list[ChatMessage]) -> list[ChatMessage]:
    cleaned: list[ChatMessage] = []
    for m in messages:
        content = (m.content or "").strip()
        if content:
            cleaned.append(ChatMessage(m.role, content))
    return cleaned


def _supports_multimodal_kwargs(stream_fn: Any) -> bool:
    try:
        sig = inspect.signature(stream_fn)
    except (TypeError, ValueError):
        return False

    required_keys = {
        "web_search",
        "web_context",
        "pdf_context",
        "pdf_filename",
        "image_base64",
        "mime_type",
    }
    params = sig.parameters
    if any(p.kind == inspect.Parameter.VAR_KEYWORD for p in params.values()):
        return True
    return required_keys.issubset(params.keys())


async def stream_chat(
    *,
    registry: ProviderRegistry,
    settings: Settings,
    provider: str,
    model: str,
    messages: list[ChatMessage],
    recorder: Recorder,
    user_id: Any,
    system_extra: str | None = None,
    web_search: bool = False,
    web_context: str | None = None,
    pdf_context: str | None = None,
    pdf_filename: str | None = None,
    image_base64: str | None = None,
    mime_type: str | None = None,
) -> AsyncIterator[dict[str, Any]]:
    prov = registry.get(provider)
    if prov is None or not prov.configured:
        raise ProviderError(
            provider,
            "provider_unavailable",
            f"Provider '{provider}' is not configured.",
        )

    system_prompt = getattr(settings, "system_prompt", None)
    if system_extra:
        system_prompt = f"{system_prompt}\n\n{system_extra}" if system_prompt else system_extra

    await recorder.record_start(
        user_id=user_id,
        provider=provider,
        model=model,
        web_search=web_search,
        has_pdf=bool(pdf_context),
        has_image=bool(image_base64),
    )

    yield {
        "meta": {
            "provider": provider,
            "model": model,
            "fallback": False,
            "trimmed": False,
        }
    }

    stream_fn = getattr(prov, "_stream", None)
    if stream_fn is None:
        raise ProviderError(
            provider,
            "unsupported_stream",
            f"Provider '{provider}' does not support streaming.",
        )

    extra_kwargs = {
        "web_search": web_search,
        "web_context": web_context,
        "pdf_context": pdf_context,
        "pdf_filename": pdf_filename,
        "image_base64": image_base64,
        "mime_type": mime_type,
    }

    if _supports_multimodal_kwargs(stream_fn):
        chunks: AsyncIterator[StreamChunk] = stream_fn(
            model,
            messages,
            system_prompt,
            **extra_kwargs,
        )
    else:
        chunks = stream_fn(model, messages, system_prompt)

    total_in = 0
    total_out = 0
    async for chunk in chunks:
        if chunk.delta:
            yield {"delta": chunk.delta}
        if chunk.usage:
            total_in = chunk.usage.input_tokens
            total_out = chunk.usage.output_tokens
            yield {
                "usage": {
                    "input_tokens": total_in,
                    "output_tokens": total_out,
                    "estimated": False,
                }
            }

    await recorder.record_done(
        user_id=user_id,
        provider=provider,
        model=model,
        input_tokens=total_in,
        output_tokens=total_out,
    )
