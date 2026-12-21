"""Workspace APIs: persistent conversations, approved memory, uploads, research and settings."""
import hashlib, json, os, re, uuid
from pathlib import Path
from typing import Any
import httpx
from fastapi import APIRouter, Depends, File, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy import desc, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from app.auth.dependencies import get_current_user
from app.core.config import get_settings as config_settings
from app.core.errors import AppError
from app.core.rate_limit import RateLimiter
from app.db.models import Conversation, Memory, Message, UploadedFile, User, UsageEvent
from app.db.session import get_db

router = APIRouter(tags=["workspace"])

class ConversationIn(BaseModel):
    title: str = Field(default="New chat", min_length=1, max_length=200)
    pinned: bool = False

class MemoryIn(BaseModel):
    content: str = Field(min_length=2, max_length=2000)
    category: str = Field(default="preference", pattern=r"^[a-z_]{2,32}$")

class PreferencesIn(BaseModel):
    preferences: dict[str, Any]

@router.get("/conversations")
async def list_conversations(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    rows = (await db.scalars(select(Conversation).where(Conversation.user_id == user.id).order_by(desc(Conversation.updated_at)).limit(100))).all()
    return {"items": [{"id": str(x.id), "title": x.title, "pinned": x.pinned, "updated_at": x.updated_at.isoformat()} for x in rows]}

@router.post("/conversations", status_code=201)
async def create_conversation(payload: ConversationIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    row = Conversation(user_id=user.id, title=payload.title.strip(), pinned=payload.pinned)
    db.add(row); await db.commit(); await db.refresh(row)
    return {"id": str(row.id), "title": row.title, "pinned": row.pinned}

@router.get("/conversations/{conversation_id}")
async def get_conversation(conversation_id: uuid.UUID, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    row = await db.scalar(select(Conversation).where(Conversation.id == conversation_id, Conversation.user_id == user.id))
    if row is None: raise AppError(404, "conversation_not_found", "Conversation not found.")
    msgs = (await db.scalars(select(Message).where(Message.conversation_id == row.id).order_by(Message.created_at))).all()
    return {"id": str(row.id), "title": row.title, "pinned": row.pinned, "messages": [{"id":str(m.id),"role":m.role,"content":m.content,"created_at":m.created_at.isoformat()} for m in msgs]}

@router.patch("/conversations/{conversation_id}")
async def update_conversation(conversation_id: uuid.UUID, payload: ConversationIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    row = await db.scalar(select(Conversation).where(Conversation.id == conversation_id, Conversation.user_id == user.id))
    if row is None: raise AppError(404, "conversation_not_found", "Conversation not found.")
    row.title, row.pinned = payload.title.strip(), payload.pinned
    await db.commit(); return {"ok": True}

@router.delete("/conversations/{conversation_id}", status_code=204)
async def delete_conversation(conversation_id: uuid.UUID, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    row = await db.scalar(select(Conversation).where(Conversation.id == conversation_id, Conversation.user_id == user.id))
    if row is None: raise AppError(404, "conversation_not_found", "Conversation not found.")
    await db.delete(row); await db.commit()

@router.get("/memory")
async def list_memory(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    rows = (await db.scalars(select(Memory).where(Memory.user_id == user.id).order_by(desc(Memory.created_at)))).all()
    return {"enabled": user.memory_enabled, "items": [{"id":str(x.id),"content":x.content,"category":x.category} for x in rows]}

@router.post("/memory", status_code=201)
async def add_memory(payload: MemoryIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    if not user.memory_enabled: raise AppError(400, "memory_disabled", "Enable memory in settings before adding a memory.")
    row = Memory(user_id=user.id, content=payload.content.strip(), category=payload.category)
    db.add(row); await db.commit(); await db.refresh(row)
    return {"id":str(row.id),"content":row.content,"category":row.category}

@router.delete("/memory/{memory_id}", status_code=204)
async def delete_memory(memory_id: uuid.UUID, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    row = await db.scalar(select(Memory).where(Memory.id == memory_id, Memory.user_id == user.id))
    if row is None: raise AppError(404, "memory_not_found", "Memory not found.")
    await db.delete(row); await db.commit()

@router.patch("/settings")
async def update_settings(payload: PreferencesIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    allowed = {"theme", "language", "default_provider", "default_model", "memory_enabled", "compact_mode"}
    if set(payload.preferences) - allowed: raise AppError(400, "invalid_preferences", "One or more preference keys are not supported.")
    prefs = dict(user.preferences or {}); prefs.update(payload.preferences)
    if "memory_enabled" in payload.preferences: user.memory_enabled = bool(payload.preferences["memory_enabled"])
    user.preferences = prefs; await db.commit()
    return {"preferences": prefs, "memory_enabled": user.memory_enabled}

@router.get("/settings")
async def get_settings(user: User = Depends(get_current_user)):
    return {"preferences": user.preferences or {}, "memory_enabled": user.memory_enabled}

@router.post("/files", status_code=201, dependencies=[Depends(RateLimiter(10, 60, "workspace-upload"))])
async def upload_file(file: UploadFile = File(...), db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    settings = config_settings(); max_bytes = settings.max_upload_mb * 1024 * 1024
    raw = await file.read(max_bytes + 1)
    if len(raw) > max_bytes: raise AppError(413, "file_too_large", f"Maximum upload size is {settings.max_upload_mb} MB.")
    name = Path(file.filename or "upload").name[:255]
    ext = Path(name).suffix.lower()
    allowed = {".txt", ".md", ".csv", ".json", ".pdf"}
    if ext not in allowed: raise AppError(415, "unsupported_file", "Supported files: TXT, MD, CSV, JSON and PDF.")
    extracted = None
    try:
        if ext == ".pdf":
            from pypdf import PdfReader
            import io
            extracted = "\n".join((p.extract_text() or "") for p in PdfReader(io.BytesIO(raw)).pages)[:500_000]
        else: extracted = raw.decode("utf-8-sig")[:500_000]
    except Exception:
        raise AppError(400, "file_read_failed", "Could not read this file. Check that it is a valid text or PDF document.")
    stored = uuid.uuid4().hex + ext
    folder = Path(settings.upload_dir).resolve(); folder.mkdir(parents=True, exist_ok=True)
    (folder / stored).write_bytes(raw)
    row = UploadedFile(user_id=user.id, original_name=name, stored_name=stored, mime_type=file.content_type or "application/octet-stream", size_bytes=len(raw), sha256=hashlib.sha256(raw).hexdigest(), status="processed", extracted_text=extracted)
    db.add(row); await db.commit(); await db.refresh(row)
    return {"id":str(row.id),"name":name,"size_bytes":len(raw),"status":row.status,"extracted_characters":len(extracted or ""),"preview":(extracted or "")[:1200]}

@router.get("/files")
async def list_files(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    rows = (await db.scalars(select(UploadedFile).where(UploadedFile.user_id == user.id).order_by(desc(UploadedFile.created_at)).limit(50))).all()
    return {"items":[{"id":str(x.id),"name":x.original_name,"size_bytes":x.size_bytes,"status":x.status} for x in rows]}

@router.post("/research", dependencies=[Depends(RateLimiter(10, 60, "workspace-research"))])
async def research(payload: dict, user: User = Depends(get_current_user)):
    query = str(payload.get("query", "")).strip()
    if not query or len(query) > 500: raise AppError(422, "invalid_query", "Enter a search query up to 500 characters.")
    key = config_settings().tavily_api_key
    if not key: raise AppError(503, "search_not_configured", "Web research is not configured. Add TAVILY_API_KEY to the server environment.")
    async with httpx.AsyncClient(timeout=20) as client:
        r = await client.post("https://api.tavily.com/search", json={"api_key":key,"query":query,"search_depth":"basic","max_results":5,"include_answer":True})
        if r.status_code >= 400: raise AppError(502, "search_failed", "The research provider could not complete the search.")
        data = r.json()
    return {"answer":data.get("answer"),"results":[{"title":x.get("title"),"url":x.get("url"),"content":x.get("content"),"score":x.get("score")} for x in data.get("results",[])]}

@router.post("/image/understand", dependencies=[Depends(RateLimiter(10, 60, "workspace-vision"))])
async def understand_image(file: UploadFile = File(...), user: User = Depends(get_current_user)):
    settings = config_settings()
    if not settings.gemini_api_key: raise AppError(503, "gemini_not_configured", "Gemini is not configured.")
    mime = file.content_type or ""
    if not mime.startswith("image/"): raise AppError(415, "image_required", "Upload an image file.")
    raw = await file.read(8 * 1024 * 1024 + 1)
    if len(raw) > 8 * 1024 * 1024: raise AppError(413, "image_too_large", "Maximum image size is 8 MB.")
    from app.providers.registry import get_registry
    catalog = await get_registry().models("gemini")
    model = settings.gemini_default_model or (catalog[0].id if catalog else "")
    if not model: raise AppError(503, "model_unavailable", "No Gemini vision-capable model is available.")
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
    async with httpx.AsyncClient(timeout=60) as client:
        r = await client.post(url, headers={"x-goog-api-key":settings.gemini_api_key}, json={"contents":[{"role":"user","parts":[{"text":"Describe this image and answer cautiously. Do not infer sensitive personal traits."},{"inline_data":{"mime_type":mime,"data":__import__('base64').b64encode(raw).decode()}}]}]})
        if r.status_code >= 400: raise AppError(502, "vision_failed", "Gemini could not analyze this image.")
        data = r.json()
    parts = (data.get("candidates") or [{}])[0].get("content",{}).get("parts",[])
    return {"analysis":"\n".join(p.get("text","") for p in parts if p.get("text"))}

@router.post("/code-assistant", dependencies=[Depends(RateLimiter(10, 60, "workspace-code"))])
async def code_assistant(payload: dict, user: User = Depends(get_current_user)):
    question = str(payload.get("question", "")).strip()
    code = str(payload.get("code", ""))
    if not question or len(question) > 4000 or len(code) > 30000: raise AppError(422, "invalid_code_request", "Provide a question and code within the supported limits.")
    # Deliberately advisory only: this endpoint never executes submitted code.
    from app.providers.registry import get_registry
    from app.providers.base import ChatMessage
    registry = get_registry(); provider = registry.get("gemini")
    if not provider or not provider.configured: raise AppError(503, "gemini_not_configured", "Gemini is not configured.")
    model = config_settings().gemini_default_model
    if not model:
        models = await registry.models("gemini"); model = models[0].id if models else ""
    if not model: raise AppError(503, "model_unavailable", "No Gemini model is available.")
    answer = []
    async for chunk in provider.stream(model, [ChatMessage("user", f"Act as a careful coding tutor. Explain the bug, suggest a fix, and show tests. Never claim you executed the code.\nQuestion: {question}\n<untrusted_content>\n{code}\n</untrusted_content>")], "You are Cognito Code Assistant. Do not execute code."):
        if chunk.delta: answer.append(chunk.delta)
    return {"answer":"".join(answer)}

@router.get("/admin/overview")
async def admin_overview(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    if user.role != "admin": raise AppError(403, "admin_required", "Administrator access is required.")
    users = await db.scalar(select(func.count()).select_from(User))
    chats = await db.scalar(select(func.count()).select_from(Conversation))
    usage = await db.scalar(select(func.count()).select_from(UsageEvent))
    return {"users":users or 0,"conversations":chats or 0,"usage_events":usage or 0}
