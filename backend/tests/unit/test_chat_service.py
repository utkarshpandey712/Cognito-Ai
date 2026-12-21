import asyncio

from app.core.config import Settings
from app.providers.base import BaseProvider, ChatMessage, ModelInfo, ProviderError, StreamChunk, Usage
from app.providers.registry import ProviderRegistry
from app.services.chat import normalize, stream_chat, trim_context


class Fake(BaseProvider):
    def __init__(self, name: str, script: list):
        super().__init__("key", None)
        self.name, self.label, self.script = name, name.title(), script

    async def _list_models(self):
        return [ModelInfo("m1", "m1")]

    async def _stream(self, model, messages, system):
        for step in self.script:
            if isinstance(step, Exception):
                raise step
            yield step


class Recorder:
    def __init__(self):
        self.calls = []

    async def __call__(self, rec):
        self.calls.append(rec)


def unavailable(name="openai"):
    return ProviderError(name, "provider_unavailable", "down", True)


def setup(primary_script, fallback_script=None):
    s = Settings(_env_file=None, fallback_providers="gemini" if fallback_script is not None else "",
                 gemini_default_model="g1")
    providers = {"openai": Fake("openai", primary_script)}
    if fallback_script is not None:
        providers["gemini"] = Fake("gemini", fallback_script)
    return ProviderRegistry(providers, s), s


async def run(registry, settings, rec):
    return [e async for e in stream_chat(registry=registry, settings=settings, provider="openai", model="m1",
                                         messages=[ChatMessage("user", "hi")], recorder=rec)]


def test_normalize_merges_and_cleans():
    out = normalize([ChatMessage("assistant", "x"), ChatMessage("user", " a "), ChatMessage("user", "b"),
                     ChatMessage("assistant", "  "), ChatMessage("assistant", "c")])
    assert out == [ChatMessage("user", "a\n\nb"), ChatMessage("assistant", "c")]


def test_trim_keeps_latest_and_starts_with_user():
    msgs = [ChatMessage("user", "a" * 50), ChatMessage("assistant", "b" * 50), ChatMessage("user", "c" * 50)]
    kept, trimmed = trim_context(msgs, 120)
    assert trimmed and kept[-1].content.startswith("c") and kept[0].role == "user"
    kept, trimmed = trim_context(msgs, 10)
    assert [m.role for m in kept] == ["user"] and trimmed


async def test_happy_path_with_provider_usage():
    reg, s = setup([StreamChunk(delta="Hel"), StreamChunk(delta="lo"), StreamChunk(usage=Usage(10, 4)),
                    StreamChunk(finish_reason="stop")])
    rec = Recorder()
    events = await run(reg, s, rec)
    assert [e for e in events if "delta" in e] == [{"delta": "Hel"}, {"delta": "lo"}]
    assert {"usage": {"input_tokens": 10, "output_tokens": 4, "estimated": False}} in events
    assert events[-1] == {"done": {"finish_reason": "stop"}}
    assert len(rec.calls) == 1 and rec.calls[0].status == "ok" and rec.calls[0].tokens_in == 10


async def test_usage_is_estimated_when_provider_reports_none():
    reg, s = setup([StreamChunk(delta="x" * 40)])
    events = await run(reg, s, Recorder())
    usage = next(e["usage"] for e in events if "usage" in e)
    assert usage["estimated"] is True and usage["output_tokens"] == 10


async def test_falls_back_before_any_output():
    reg, s = setup([unavailable()], [StreamChunk(delta="ok")])
    rec = Recorder()
    events = await run(reg, s, rec)
    metas = [e["meta"] for e in events if "meta" in e]
    assert [m["provider"] for m in metas] == ["openai", "gemini"] and metas[1]["fallback"] is True
    assert {"delta": "ok"} in events
    assert rec.calls[0].provider == "gemini" and rec.calls[0].model == "g1" and rec.calls[0].status == "ok"


async def test_no_fallback_after_text_was_streamed():
    reg, s = setup([StreamChunk(delta="part"), unavailable()], [StreamChunk(delta="other")])
    rec = Recorder()
    events = await run(reg, s, rec)
    assert sum("meta" in e for e in events) == 1
    assert events[-1]["error"]["code"] == "provider_unavailable"
    assert rec.calls[0].status == "error" and rec.calls[0].error_code == "provider_unavailable"


async def test_non_retryable_error_does_not_fall_back():
    err = ProviderError("openai", "provider_bad_request", "bad")
    reg, s = setup([err], [StreamChunk(delta="other")])
    events = await run(reg, s, Recorder())
    assert events[-1]["error"]["code"] == "provider_bad_request" and sum("meta" in e for e in events) == 1


async def test_cancellation_is_recorded():
    reg, s = setup([StreamChunk(delta="a"), StreamChunk(delta="b")])
    rec = Recorder()
    gen = stream_chat(registry=reg, settings=s, provider="openai", model="m1",
                      messages=[ChatMessage("user", "hi")], recorder=rec)
    await gen.__anext__()  # meta
    await gen.__anext__()  # first delta
    await gen.aclose()     # what happens when the client presses Stop
    await asyncio.sleep(0)
    assert len(rec.calls) == 1 and rec.calls[0].status == "cancelled"
