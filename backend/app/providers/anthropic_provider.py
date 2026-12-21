from collections.abc import AsyncIterator

from app.providers.base import (BaseProvider, ChatMessage, ModelInfo, ProviderError, StreamChunk, Usage,
                                error_from_response, iter_sse)

BASE = "https://api.anthropic.com/v1"


class AnthropicProvider(BaseProvider):
    name, label = "anthropic", "Anthropic"

    def _headers(self) -> dict:
        return {"x-api-key": self._key, "anthropic-version": "2023-06-01"}

    async def _list_models(self) -> list[ModelInfo]:
        out: list[ModelInfo] = []
        params: dict = {"limit": 100}
        for _ in range(5):  # safety cap on pagination
            data = await self._get_json(f"{BASE}/models", self._headers(), params)
            out += [ModelInfo(id=m["id"], label=m.get("display_name") or m["id"]) for m in data.get("data", [])]
            if not data.get("has_more") or not data.get("last_id"):
                break
            params = {"limit": 100, "after_id": data["last_id"]}
        return out

    async def _stream(self, model: str, messages: list[ChatMessage], system: str | None) -> AsyncIterator[StreamChunk]:
        payload: dict = {"model": model, "max_tokens": self.max_output_tokens, "stream": True,
                         "messages": [{"role": m.role, "content": m.content} for m in messages]}
        if system:
            payload["system"] = system
        tokens_in = tokens_out = 0
        async with self.client.stream("POST", f"{BASE}/messages", headers=self._headers(), json=payload) as resp:
            if resp.status_code >= 400:
                raise error_from_response(self.name, self.label, resp.status_code, await resp.aread())
            async for event, data in iter_sse(resp):
                obj = self._loads(data)
                if obj is None:
                    continue
                if event == "message_start":
                    tokens_in = ((obj.get("message") or {}).get("usage") or {}).get("input_tokens", 0)
                elif event == "content_block_delta":
                    d = obj.get("delta") or {}
                    if d.get("type") == "text_delta" and d.get("text"):
                        yield StreamChunk(delta=d["text"])
                elif event == "message_delta":
                    tokens_out = (obj.get("usage") or {}).get("output_tokens", tokens_out)
                    stop = (obj.get("delta") or {}).get("stop_reason")
                    if stop:
                        yield StreamChunk(finish_reason=stop)
                elif event == "error":
                    etype = (obj.get("error") or {}).get("type", "")
                    retry = etype in ("overloaded_error", "api_error", "rate_limit_error")
                    raise ProviderError(self.name, "provider_unavailable" if retry else "provider_error",
                                        f"{self.label} reported an error during streaming.", retry)
                elif event == "message_stop":
                    break
        yield StreamChunk(usage=Usage(tokens_in, tokens_out))
