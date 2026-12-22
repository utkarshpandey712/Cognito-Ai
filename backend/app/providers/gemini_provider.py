import asyncio
import base64
from collections.abc import AsyncIterator
import os
import re

from app.providers.base import (
    BaseProvider,
    ChatMessage,
    ModelInfo,
    ProviderError,
    StreamChunk,
    Usage,
    error_from_response,
    iter_sse,
)

BASE = "https://generativelanguage.googleapis.com/v1beta"
_EXCLUDE = (
    "embedding",
    "tts",
    "image",
    "live",
    "audio",
    "aqa",
    "imagen",
    "veo",
    "transcribe",
    "computer-use",
    "antigravity",
)
_ALLOWED_PREFIXES = ("gemini", "deep-research")
_DATA_URL_RE = re.compile(r"^data:([^;]+);base64,(.+)$", re.DOTALL)
_DEFAULT_FALLBACK_MODELS = (
    "gemini-2.5-flash",
    "gemini-2.5-flash-lite",
    "gemini-2.0-flash",
)


def _normalize_inline_data(mime_type: str | None, data: str) -> dict | None:
    raw = (data or "").strip()
    if not raw:
        return None
    detected_mime = (mime_type or "").strip()
    match = _DATA_URL_RE.match(raw)
    if match:
        detected_mime = detected_mime or match.group(1).strip()
        raw = match.group(2).strip()
    try:
        base64.b64decode(raw, validate=True)
    except Exception:
        return None
    if not detected_mime:
        return None
    return {"mime_type": detected_mime, "data": raw}


def _extract_attachments_from_messages(messages: list[ChatMessage]) -> list[dict]:
    parts: list[dict] = []
    for m in messages:
        atts = getattr(m, "attachments", None) or []
        for att in atts:
            if not isinstance(att, dict):
                continue
            kind = (att.get("type") or att.get("kind") or "").lower()
            mime = att.get("mime_type") or att.get("mimeType")
            b64 = att.get("base64") or att.get("data") or att.get("url") or ""
            if kind in ("image", "img") or (isinstance(mime, str) and mime.startswith("image/")):
                inline = _normalize_inline_data(mime, str(b64))
                if inline:
                    parts.append({"inline_data": inline})
    return parts


def _build_payload(
    messages: list[ChatMessage],
    system: str | None,
    omit_system_instruction: bool = False,
    pdf_context: str | None = None,
    pdf_filename: str | None = None,
    web_context: str | None = None,
    web_search: bool = False,
    image_base64: str | None = None,
    mime_type: str | None = None,
    omit_tools: bool = False,
) -> dict:
    contents = [
        {
            "role": "user" if m.role == "user" else "model",
            "parts": [{"text": m.content}],
        }
        for m in messages
    ]

    image_parts = _extract_attachments_from_messages(messages)
    direct_inline = _normalize_inline_data(mime_type, image_base64 or "") if image_base64 else None
    if direct_inline:
        image_parts.append({"inline_data": direct_inline})

    context_blocks: list[str] = []
    if web_context and web_context.strip():
        context_blocks.append(f"[Web Research Context]\n{web_context.strip()}")
    if pdf_context and pdf_context.strip():
        label = f" ({pdf_filename})" if pdf_filename else ""
        context_blocks.append(f"[Attached PDF Content{label}]\n{pdf_context.strip()}")

    if context_blocks or image_parts:
        target_idx = next((i for i in range(len(contents) - 1, -1, -1) if contents[i]["role"] == "user"), None)
        if target_idx is None:
            contents.append({"role": "user", "parts": []})
            target_idx = len(contents) - 1

        target_parts = contents[target_idx]["parts"]
        if context_blocks:
            joined_ctx = "\n\n".join(context_blocks)
            if target_parts and "text" in target_parts[0]:
                target_parts[0]["text"] = f"{joined_ctx}\n\n[User Question]\n{target_parts[0]['text']}"
            else:
                target_parts.insert(0, {"text": joined_ctx})

        for img_part in image_parts:
            target_parts.append(img_part)

    if system and omit_system_instruction:
        prefix = f"[System Instructions]\n{system.strip()}\n\n"
        for item in contents:
            if item["role"] == "user" and item["parts"] and "text" in item["parts"][0]:
                item["parts"][0]["text"] = prefix + item["parts"][0]["text"]
                break
        else:
            contents.insert(0, {"role": "user", "parts": [{"text": prefix.strip()}]})

    payload: dict = {"contents": contents}
    if system and not omit_system_instruction:
        payload["systemInstruction"] = {"parts": [{"text": system}]}

    if web_search and not omit_tools:
        payload["tools"] = [{"google_search": {}}]

    return payload


def _parse_fallback_models() -> list[str]:
    raw_env = os.getenv("GEMINI_FALLBACK_MODELS", "")
    models = [
        item.removeprefix("models/").strip()
        for item in raw_env.split(",")
        if item.strip()
    ]
    return models or list(_DEFAULT_FALLBACK_MODELS)


class GeminiProvider(BaseProvider):
    name, label = "gemini", "Google Gemini"

    def _headers(self) -> dict:
        return {"x-goog-api-key": (self._key or "").strip()}

    async def _list_models(self) -> list[ModelInfo]:
        out: list[ModelInfo] = []
        params: dict = {"pageSize": 200}
        for _ in range(5):
            data = await self._get_json(f"{BASE}/models", self._headers(), params)
            for m in data.get("models", []):
                mid = str(m.get("name", "")).removeprefix("models/")
                if (
                    any(mid.startswith(prefix) for prefix in _ALLOWED_PREFIXES)
                    and "generateContent" in m.get("supportedGenerationMethods", [])
                    and not any(x in mid for x in _EXCLUDE)
                ):
                    out.append(ModelInfo(id=mid, label=m.get("displayName") or mid))
            token = data.get("nextPageToken")
            if not token:
                break
            params = {"pageSize": 200, "pageToken": token}
        return out

    async def _stream(
        self,
        model: str,
        messages: list[ChatMessage],
        system: str | None,
        *,
        pdf_context: str | None = None,
        pdf_filename: str | None = None,
        web_context: str | None = None,
        web_search: bool = False,
        image_base64: str | None = None,
        mime_type: str | None = None,
    ) -> AsyncIterator[StreamChunk]:
        default_model = (
            (os.getenv("GEMINI_DEFAULT_MODEL") or "gemini-2.5-flash")
            .removeprefix("models/")
            .strip()
        )
        requested = (model or "").removeprefix("models/").strip()

        candidates: list[str] = []
        for candidate in (requested, default_model, *_parse_fallback_models()):
            if candidate and not candidate.startswith("antigravity") and candidate not in candidates:
                candidates.append(candidate)

        if not candidates:
            candidates = ["gemini-2.5-flash"]

        last_err: Exception | None = None
        for idx, candidate_model in enumerate(candidates):
            omit_sys = False
            omit_tools = False
            usage: Usage | None = None
            url = f"{BASE}/models/{candidate_model}:streamGenerateContent"

            for attempt in range(3):
                payload = _build_payload(
                    messages,
                    system,
                    omit_system_instruction=omit_sys,
                    pdf_context=pdf_context,
                    pdf_filename=pdf_filename,
                    web_context=web_context,
                    web_search=web_search,
                    image_base64=image_base64,
                    mime_type=mime_type,
                    omit_tools=omit_tools,
                )
                async with self.client.stream(
                    "POST",
                    url,
                    params={"alt": "sse"},
                    headers=self._headers(),
                    json=payload,
                ) as resp:
                    if resp.status_code == 429 and attempt < 2:
                        await asyncio.sleep(1.5 * (attempt + 1))
                        continue

                    if resp.status_code >= 400:
                        raw_body = await resp.aread()
                        body_text = raw_body.decode("utf-8", errors="ignore")

                        if "only supports Interactions API" in body_text:
                            raise ProviderError(
                                self.name,
                                "interactions_api_only",
                                "Yeh model standard chat streaming ke bajay Interactions API use karta hai. Kripya doosra model ya provider chunein.",
                                True,
                            )

                        if (
                            resp.status_code == 400
                            and "Developer instruction is not enabled" in body_text
                            and not omit_sys
                        ):
                            omit_sys = True
                            continue

                        if (
                            resp.status_code == 400
                            and web_search
                            and not omit_tools
                            and (
                                "google_search" in body_text
                                or "Tool" in body_text
                                or "Search grounding" in body_text
                            )
                        ):
                            omit_tools = True
                            continue

                        if resp.status_code in (403, 404) and idx + 1 < len(candidates):
                            last_err = error_from_response(self.name, self.label, resp.status_code, raw_body)
                            break

                        if resp.status_code == 429:
                            raise ProviderError(
                                self.name,
                                "rate_limited",
                                "Abhi Gemini par thoda traffic ya limit zyada hai. Kripya kuch seconds baad dobara try karein ya doosra model chunein.",
                                True,
                            )
                        if resp.status_code == 404:
                            raise ProviderError(
                                self.name,
                                "model_not_found",
                                "Yeh model is API key ke saath available nahi hai. Kripya koi aur supported model chunein.",
                                True,
                            )
                        raise error_from_response(self.name, self.label, resp.status_code, raw_body)

                    async for _, data in iter_sse(resp):
                        obj = self._loads(data)
                        if obj is None:
                            continue
                        if "error" in obj:
                            err_obj = obj.get("error") if isinstance(obj.get("error"), dict) else {}
                            err_msg = err_obj.get("message") or (
                                f"{self.label} me response generate karte waqt ek samasya aayi. Kripya dobara try karein."
                            )
                            raise ProviderError(self.name, "provider_error", err_msg, True)
                        if (obj.get("promptFeedback") or {}).get("blockReason") and not obj.get("candidates"):
                            raise ProviderError(
                                self.name,
                                "provider_blocked",
                                f"{self.label} ne safety policy ke kaaran is request ko rok diya. Kripya message badal kar try karein.",
                            )
                        if obj.get("usageMetadata"):
                            u = obj["usageMetadata"]
                            prompt_tokens = u.get("promptTokenCount") or 0
                            cand_tokens = u.get("candidatesTokenCount") or 0
                            thought_tokens = u.get("thoughtsTokenCount") or 0
                            usage = Usage(prompt_tokens, cand_tokens + thought_tokens)
                        for cand in obj.get("candidates") or []:
                            for part in (cand.get("content") or {}).get("parts") or []:
                                if part.get("text") and not part.get("thought"):
                                    yield StreamChunk(delta=part["text"])
                            if cand.get("finishReason"):
                                yield StreamChunk(finish_reason=cand["finishReason"])

                    if usage:
                        yield StreamChunk(usage=usage)
                    return

        if isinstance(last_err, ProviderError):
            raise last_err
        raise ProviderError(
            self.name,
            "model_unavailable",
            "Chuna gaya model is key ke saath available nahi hai. Kripya koi aur model chunein.",
            True,
        )