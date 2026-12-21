
import json
import logging

from fastapi import APIRouter, Depends
from fastapi.responses import StreamingResponse
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.dependencies import get_current_user
from app.core.config import Settings, get_settings
from app.core.errors import AppError
from app.core.rate_limit import RateLimiter
from app.db.models import Conversation, Memory, Message, User
from app.db.session import get_db
from app.providers.base import ChatMessage, ProviderError
from app.providers.registry import ProviderRegistry, get_registry
from app.schemas.chat import ChatRequest
from app.services.chat import Recorder, get_recorder, normalize, stream_chat
from app.services.web_search import format_search_context, search_web

log = logging.getLogger("app.chat.api")
router = APIRouter(tags=["chat"])


def _sse(obj: dict) -> str:
    return f"data: {json.dumps(obj, ensure_ascii=False)}\n\n"


def _build_system_extra(
    memory_context: str,
    req: ChatRequest,
    web_context: str | None,
) -> str | None:
    blocks = []

    if memory_context.strip():
        blocks.append(f"[User Memory]\n{memory_context.strip()}")

    if web_context and web_context.strip():
        blocks.append(f"[Web Research Context]\n{web_context.strip()}")

    if req.pdf_context and req.pdf_context.strip():
        label = f" ({req.pdf_filename})" if req.pdf_filename else ""
        blocks.append(
            f"[Attached PDF Content{label}]\n{req.pdf_context.strip()}"
        )

    return "\n\n".join(blocks) if blocks else None


@router.post(
    "/chat/stream",
    dependencies=[
        Depends(
            RateLimiter(
                get_settings().chat_rate_limit_per_minute,
                60,
                "chat",
            )
        )
    ],
)
async def chat_stream(
    req: ChatRequest,
    registry: ProviderRegistry = Depends(get_registry),
    settings: Settings = Depends(get_settings),
    recorder: Recorder = Depends(get_recorder),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    provider = registry.get(req.provider)

    if provider is None or not provider.configured:
        raise AppError(
            400,
            "provider_unavailable",
            f"Provider '{req.provider}' is not configured on this server.",
        )

    try:
        known = {m.id for m in await registry.models(req.provider)}
    except ProviderError as e:
        raise AppError(502, e.code, e.message)

    if req.model not in known:
        raise AppError(
            400,
            "unknown_model",
            f"Model '{req.model}' is not available for {provider.label}.",
        )

    messages = normalize(
        [ChatMessage(m.role, m.content) for m in req.messages]
    )

    if not messages or messages[-1].role != "user":
        raise AppError(
            400,
            "invalid_messages",
            "The last message must be a non-empty user message.",
        )

    # Save simple user values before database operations.
    user_id = current_user.id
    memory_enabled = current_user.memory_enabled

    conversation_id = req.conversation_id
    memory_context = ""
    web_context = None
    system_extra = None

    try:
        # Conversation handling
        conversation = None

        if conversation_id:
            conversation = await db.scalar(
                select(Conversation).where(
                    Conversation.id == conversation_id,
                    Conversation.user_id == user_id,
                )
            )

            if conversation is None:
                first = messages[-1].content.strip().replace("\n", " ")

                conversation = Conversation(
                    id=conversation_id,
                    user_id=user_id,
                    title=first[:60] + ("…" if len(first) > 60 else ""),
                    provider=req.provider,
                    model=req.model,
                )

                db.add(conversation)

                try:
                    await db.flush()

                except IntegrityError:
                    await db.rollback()

                    conversation = await db.scalar(
                        select(Conversation).where(
                            Conversation.id == conversation_id,
                            Conversation.user_id == user_id,
                        )
                    )

                    if conversation is None:
                        raise AppError(
                            409,
                            "conversation_conflict",
                            "Conversation ID already exists or is unavailable.",
                        )

        else:
            first = messages[-1].content.strip().replace("\n", " ")

            conversation = Conversation(
                user_id=user_id,
                title=first[:60] + ("…" if len(first) > 60 else ""),
                provider=req.provider,
                model=req.model,
            )

            db.add(conversation)
            await db.flush()

        # Capture ID before commit.
        conversation_id = conversation.id

        conversation.provider = req.provider
        conversation.model = req.model

        # Memory
        memory_rows = []

        if memory_enabled:
            memory_rows = (
                await db.scalars(
                    select(Memory)
                    .where(Memory.user_id == user_id)
                    .order_by(Memory.created_at.desc())
                    .limit(20)
                )
            ).all()

        memory_context = "\n".join(
            f"- {m.content}" for m in memory_rows
        )

        # Web search
        if req.web_search:
            try:
                results = await search_web(messages[-1].content)
                formatted = format_search_context(results)
                web_context = formatted or None

            except Exception:
                log.warning(
                    "Web search failed; continuing without external search snippets",
                    exc_info=True,
                )

        # System context
        system_extra = _build_system_extra(
            memory_context,
            req,
            web_context,
        )

        # Save user message
        saved_user_content = messages[-1].content

        if req.pdf_filename:
            saved_user_content += f"\n[PDF: {req.pdf_filename}]"

        if req.image_base64:
            saved_user_content += "\n[Image attached]"

        db.add(
            Message(
                conversation_id=conversation_id,
                role="user",
                content=saved_user_content,
            )
        )

        await db.commit()

    except Exception:
        await db.rollback()
        raise

    # Streaming response
    async def events():
        assistant_text = ""

        try:
            stream_kwargs = {
                "registry": registry,
                "settings": settings,
                "provider": req.provider,
                "model": req.model,
                "messages": messages,
                "recorder": recorder,
                "user_id": user_id,
                "system_extra": system_extra,
            }

            extra_call_kwargs = {
                "web_search": req.web_search,
                "web_context": web_context,
                "pdf_context": req.pdf_context,
                "pdf_filename": req.pdf_filename,
                "image_base64": req.image_base64,
                "mime_type": req.mime_type,
            }

            try:
                gen = stream_chat(
                    **stream_kwargs,
                    **extra_call_kwargs,
                )

                async for ev in gen:
                    if ev.get("delta"):
                        assistant_text += ev["delta"]

                    yield _sse(ev)

            except TypeError:
                # Backward compatibility with older stream_chat signature
                async for ev in stream_chat(**stream_kwargs):
                    if ev.get("delta"):
                        assistant_text += ev["delta"]

                    yield _sse(ev)

            if assistant_text:
                db.add(
                    Message(
                        conversation_id=conversation_id,
                        role="assistant",
                        content=assistant_text,
                        provider=req.provider,
                        model=req.model,
                    )
                )

                await db.commit()

        except Exception:
            log.exception("Unexpected error while streaming chat")

            await db.rollback()

            yield _sse({
                "error": {
                    "code": "internal_error",
                    "message": "Something went wrong on our side.",
                }
            })

        yield "data: [DONE]\n\n"

    return StreamingResponse(
        events(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
            "X-Conversation-ID": str(conversation_id),
        },
    )
