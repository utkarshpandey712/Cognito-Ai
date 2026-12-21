import re
from collections.abc import AsyncIterator

from app.providers.base import (BaseProvider, ChatMessage, ModelInfo, ProviderError, StreamChunk, Usage,
                                error_from_response, iter_sse)

BASE = "https://api.openai.com/v1"
_EXCLUDE = ("embedding", "whisper", "tts", "dall-e", "moderation", "audio", "realtime",
            "transcribe", "image", "search", "davinci", "babbage", "instruct", "codex")


def _is_chat_model(mid: str) -> bool:
    chatty = mid.startswith(("gpt-", "chatgpt-")) or re.match(r"^o\d", mid) is not None
    return chatty and not any(x in mid for x in _EXCLUDE)


class OpenAIProvider(BaseProvider):
    name, label = "openai", "OpenAI"

    def _headers(self) -> dict:
        return {"Authorization": f"Bearer {self._key}"}

    async def _list_models(self) -> list[ModelInfo]:
        data = await self._get_json(f"{BASE}/models", self._headers())
        items = [m for m in data.get("data", []) if _is_chat_model(str(m.get("id", "")))]
        items.sort(key=lambda m: m.get("created", 0), reverse=True)
        return [ModelInfo(id=m["id"], label=m["id"]) for m in items]

    async def _stream(self, model: str, messages: list[ChatMessage], system: str | None) -> AsyncIterator[StreamChunk]:
        msgs = ([{"role": "system", "content": system}] if system else []) + \
               [{"role": m.role, "content": m.content} for m in messages]
        payload = {"model": model, "messages": msgs, "stream": True, "stream_options": {"include_usage": True}}
        async with self.client.stream("POST", f"{BASE}/chat/completions", headers=self._headers(), json=payload) as resp:
            if resp.status_code >= 400:
                raise error_from_response(self.name, self.label, resp.status_code, await resp.aread())
            async for _, data in iter_sse(resp):
                if data == "[DONE]":
                    break
                obj = self._loads(data)
                if obj is None:
                    continue
                if "error" in obj:
                    raise ProviderError(self.name, "provider_error", f"{self.label} reported an error during streaming.", True)
                if obj.get("usage"):
                    u = obj["usage"]
                    yield StreamChunk(usage=Usage(u.get("prompt_tokens", 0), u.get("completion_tokens", 0)))
                for ch in obj.get("choices") or []:
                    text = (ch.get("delta") or {}).get("content")
                    if text:
                        yield StreamChunk(delta=text)
                    if ch.get("finish_reason"):
                        yield StreamChunk(finish_reason=ch["finish_reason"])
