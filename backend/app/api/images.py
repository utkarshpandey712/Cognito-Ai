import base64
import os
from pathlib import Path
from dotenv import load_dotenv
import httpx
from fastapi import APIRouter, HTTPException, Response
from pydantic import BaseModel, Field

# Ensure .env is loaded regardless of current working directory
_CURRENT = Path(__file__).resolve()
for _parent in _CURRENT.parents:
    _candidate = _parent / ".env"
    if _candidate.exists():
        load_dotenv(_candidate, override=True)

router = APIRouter(tags=["images"])

GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta"


class ImageGenerateRequest(BaseModel):
    prompt: str = Field(..., min_length=1, max_length=2000)


class ImageGenerateResponse(BaseModel):
    image_base64: str | None = None
    image_url: str | None = None


@router.post("/generate", response_model=ImageGenerateResponse)
async def generate_image(req: ImageGenerateRequest, response: Response):
    response.headers["X-Image-Handler"] = "app.api.v1.images"

    api_key = (os.getenv("GEMINI_API_KEY") or "").strip()
    if not api_key:
        raise HTTPException(
            status_code=400,
            detail="GEMINI_API_KEY .env me set nahi hai ya load nahi hui.",
        )

    image_model = (
        (os.getenv("GEMINI_IMAGE_MODEL") or "gemini-2.5-flash-image")
        .removeprefix("models/")
        .strip()
    )

    url = f"{GEMINI_BASE}/models/{image_model}:generateContent"
    headers = {"x-goog-api-key": api_key}
    payload = {
        "contents": [{"parts": [{"text": req.prompt.strip()}]}],
        "generationConfig": {
            "responseModalities": ["TEXT", "IMAGE"],
        },
    }

    try:
        async with httpx.AsyncClient(timeout=60.0) as client:
            resp = await client.post(url, headers=headers, json=payload)
    except httpx.TimeoutException:
        raise HTTPException(
            status_code=504,
            detail="Image generate karne me zyada samay laga. Kripya dobara try karein.",
        )
    except httpx.HTTPError as exc:
        raise HTTPException(
            status_code=502,
            detail=f"Image provider se connect nahi ho paya: {exc}",
        )

    if resp.status_code >= 400:
        raise HTTPException(
            status_code=resp.status_code,
            detail=f"Image API error ({resp.status_code}) on model '{image_model}': {resp.text[:400]}",
        )

    data = resp.json()
    for cand in data.get("candidates") or []:
        for part in (cand.get("content") or {}).get("parts") or []:
            inline = part.get("inlineData") or part.get("inline_data")
            if inline and inline.get("data"):
                mime = inline.get("mimeType") or inline.get("mime_type") or "image/png"
                b64_data = inline["data"]
                base64.b64decode(b64_data, validate=False)
                return ImageGenerateResponse(image_base64=f"data:{mime};base64,{b64_data}")

    raise HTTPException(
        status_code=422,
        detail="Response me koi image data nahi aaya. Kripya prompt badal kar try karein.",
    )
