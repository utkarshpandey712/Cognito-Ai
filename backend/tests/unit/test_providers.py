import json

import httpx
import pytest

from app.providers.anthropic_provider import AnthropicProvider
from app.providers.base import ChatMessage, ProviderError, Usage
from app.providers.gemini_provider import GeminiProvider
from app.providers.openai_provider import OpenAIProvider

MSGS = [ChatMessage("user", "hi"), ChatMessage("assistant", "hello"), ChatMessage("user", "again")]


def client(handler) -> httpx.AsyncClient:
    return httpx.AsyncClient(transport=httpx.MockTransport(handler))


def sse(body: str, status: int = 200) -> httpx.Response:
    return httpx.Response(status, content=body.encode(), headers={"content-type": "text/event-stream"})


async def collect(provider, model="m", system="SYS"):
    text, usage, finish = "", None, None
    async for c in provider.stream(model, MSGS, system):
        text += c.delta
        usage = c.usage or usage
        finish = c.finish_reason or finish
    return text, usage, finish


async def test_openai_stream_and_request_shape():
    seen = {}

    def handler(req: httpx.Request):
        seen["req"], seen["body"] = req, json.loads(req.content)
        return sse('data: {"choices":[{"delta":{"content":"Hel"}}]}\n\n'
                   'data: {"choices":[{"delta":{"content":"lo"},"finish_reason":"stop"}]}\n\n'
                   'data: {"choices":[],"usage":{"prompt_tokens":5,"completion_tokens":2}}\n\n'
                   "data: [DONE]\n\n")

    text, usage, finish = await collect(OpenAIProvider("sk-test", client(handler)))
    assert (text, finish) == ("Hello", "stop") and usage == Usage(5, 2)
    assert seen["req"].headers["authorization"] == "Bearer sk-test"
    assert seen["body"]["stream"] is True and seen["body"]["messages"][0] == {"role": "system", "content": "SYS"}
    assert len(seen["body"]["messages"]) == 4


async def test_anthropic_stream_and_request_shape():
    seen = {}

    def handler(req: httpx.Request):
        seen["req"], seen["body"] = req, json.loads(req.content)
        return sse('event: message_start\ndata: {"message":{"usage":{"input_tokens":7,"output_tokens":1}}}\n\n'
                   'event: ping\ndata: {}\n\n'
                   'event: content_block_delta\ndata: {"delta":{"type":"text_delta","text":"Hi"}}\n\n'
                   'event: message_delta\ndata: {"delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":3}}\n\n'
                   'event: message_stop\ndata: {}\n\n')

    text, usage, finish = await collect(AnthropicProvider("ak-test", client(handler), 2048))
    assert (text, finish) == ("Hi", "end_turn") and usage == Usage(7, 3)
    assert seen["req"].headers["x-api-key"] == "ak-test"
    assert seen["req"].headers["anthropic-version"]
    assert seen["body"]["system"] == "SYS" and seen["body"]["max_tokens"] == 2048
    assert all(m["role"] in ("user", "assistant") for m in seen["body"]["messages"])


async def test_gemini_stream_hides_key_and_ignores_thoughts():
    seen = {}

    def handler(req: httpx.Request):
        seen["req"], seen["body"] = req, json.loads(req.content)
        return sse('data: {"candidates":[{"content":{"parts":[{"text":"plan","thought":true},{"text":"Hey"}]}}]}\n\n'
                   'data: {"candidates":[{"content":{"parts":[{"text":"!"}]},"finishReason":"STOP"}],'
                   '"usageMetadata":{"promptTokenCount":4,"candidatesTokenCount":2,"thoughtsTokenCount":1}}\n\n')

    text, usage, finish = await collect(GeminiProvider("g-secret-key", client(handler)), "gemini-x")
    assert (text, finish) == ("Hey!", "STOP") and usage == Usage(4, 3)
    req = seen["req"]
    assert "g-secret-key" not in str(req.url) and req.headers["x-goog-api-key"] == "g-secret-key"
    assert req.url.path.endswith("/models/gemini-x:streamGenerateContent") and req.url.params["alt"] == "sse"
    assert [c["role"] for c in seen["body"]["contents"]] == ["user", "model", "user"]
    assert seen["body"]["systemInstruction"]["parts"][0]["text"] == "SYS"


@pytest.mark.parametrize("cls", [OpenAIProvider, AnthropicProvider, GeminiProvider])
@pytest.mark.parametrize("status,code,retryable", [
    (401, "provider_auth", False), (429, "provider_rate_limited", True),
    (503, "provider_unavailable", True), (404, "provider_model_not_found", False)])
async def test_http_errors_are_mapped_without_leaking_key(cls, status, code, retryable):
    handler = lambda req: httpx.Response(status, json={"error": {"message": "boom KEY-123"}})
    with pytest.raises(ProviderError) as ei:
        await collect(cls("KEY-123", client(handler)))
    assert ei.value.code == code and ei.value.retryable is retryable
    assert "KEY-123" not in ei.value.message


async def test_gemini_invalid_key_400_is_auth_error():
    handler = lambda req: httpx.Response(400, json={"error": {"message": "API key not valid. Please pass a valid API key."}})
    with pytest.raises(ProviderError) as ei:
        await collect(GeminiProvider("bad", client(handler)))
    assert ei.value.code == "provider_auth"


async def test_timeout_and_connection_errors_are_wrapped():
    def timeout(req):
        raise httpx.ReadTimeout("slow", request=req)

    def refused(req):
        raise httpx.ConnectError("nope", request=req)

    with pytest.raises(ProviderError) as e1:
        await collect(OpenAIProvider("k", client(timeout)))
    with pytest.raises(ProviderError) as e2:
        await OpenAIProvider("k", client(refused)).list_models()
    assert e1.value.code == "provider_timeout" and e2.value.code == "provider_unreachable"


async def test_openai_model_filter_and_order():
    data = {"data": [
        {"id": "text-embedding-3-small", "created": 5}, {"id": "gpt-old", "created": 1},
        {"id": "gpt-new", "created": 9}, {"id": "whisper-1", "created": 3}, {"id": "o3-mini", "created": 7},
        {"id": "gpt-image-1", "created": 8}, {"id": "gpt-4o-mini-tts", "created": 2}]}
    models = await OpenAIProvider("k", client(lambda r: httpx.Response(200, json=data))).list_models()
    assert [m.id for m in models] == ["gpt-new", "o3-mini", "gpt-old"]


async def test_gemini_model_filter():
    data = {"models": [
        {"name": "models/gemini-pro", "displayName": "Gemini Pro", "supportedGenerationMethods": ["generateContent"]},
        {"name": "models/text-embedding-004", "supportedGenerationMethods": ["embedContent"]},
        {"name": "models/gemini-embedding-001", "supportedGenerationMethods": ["generateContent"]},
        {"name": "models/gemini-flash", "supportedGenerationMethods": ["generateContent", "countTokens"]}]}
    models = await GeminiProvider("k", client(lambda r: httpx.Response(200, json=data))).list_models()
    assert [m.id for m in models] == ["gemini-pro", "gemini-flash"] and models[0].label == "Gemini Pro"


async def test_anthropic_model_pagination():
    def handler(req: httpx.Request):
        if "after_id" in req.url.params:
            return httpx.Response(200, json={"data": [{"id": "b"}], "has_more": False})
        return httpx.Response(200, json={"data": [{"id": "a", "display_name": "A"}], "has_more": True, "last_id": "a"})

    models = await AnthropicProvider("k", client(handler)).list_models()
    assert [m.id for m in models] == ["a", "b"]
