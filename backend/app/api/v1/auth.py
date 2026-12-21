import hashlib
import os
import secrets
import smtplib
import uuid
from datetime import datetime, timedelta, timezone
from email.message import EmailMessage

from fastapi import APIRouter, Depends, Request, Response
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import delete, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.dependencies import get_current_user
from app.auth.security import (
    create_access_token,
    hash_password,
    hash_refresh_token,
    new_refresh_token,
    verify_password,
)
from app.core.config import Settings, get_settings
from app.core.errors import AppError
from app.core.rate_limit import RateLimiter
from app.db.models import PasswordResetToken, RefreshToken, User
from app.db.session import get_db
from app.schemas.auth import AuthResponse, LoginRequest, RegisterRequest, UserResponse

router = APIRouter(prefix="/auth", tags=["authentication"])
COOKIE_NAME = "cognito_refresh"
RESET_TOKEN_TTL_MINUTES = 30


class ResetPasswordRequest(BaseModel):
    email: EmailStr


class ResetPasswordRequestResponse(BaseModel):
    message: str
    reset_link: str | None = None


class ResetPasswordConfirm(BaseModel):
    token: str = Field(min_length=10)
    new_password: str = Field(min_length=8)


def _hash_reset_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def _as_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _resolve_frontend_url(request: Request, settings: Settings) -> str:
    env_url = os.getenv("FRONTEND_URL", "").strip().rstrip("/")
    if env_url:
        return env_url

    origin = (request.headers.get("origin") or "").strip().rstrip("/")
    if origin:
        return origin

    if settings.is_production:
        return "https://cognitoai.com"

    return "http://127.0.0.1:8000"


def _send_reset_email(to_email: str, reset_link: str) -> None:
    smtp_host = os.getenv("SMTP_HOST", "").strip()
    smtp_port = int(os.getenv("SMTP_PORT", "587"))
    smtp_user = os.getenv("SMTP_USER", "").strip()
    smtp_pass = os.getenv("SMTP_PASS", "").strip()
    mail_from = os.getenv("MAIL_FROM", smtp_user or "noreply@cognitoai.com").strip()
    dev_log = os.getenv("DEV_LOG_RESET_LINK", "false").strip().lower() == "true"

    if not smtp_host or not smtp_user or not smtp_pass:
        print(f"[DEV RESET LINK] To: {to_email} -> {reset_link}")
        return

    msg = EmailMessage()
    msg["Subject"] = "Reset your Cognito AI password"
    msg["From"] = mail_from
    msg["To"] = to_email
    msg.set_content(
        f"Namaste,\n\n"
        f"Apna password reset karne ke liye neeche diye gaye link par click karein "
        f"({RESET_TOKEN_TTL_MINUTES} minutes tak valid hai):\n"
        f"{reset_link}\n\n"
        f"Agar aapne yeh request nahi ki thi, toh is email ko ignore karein.\n\n"
        f"Best regards,\nCognito AI Team"
    )

    try:
        with smtplib.SMTP(smtp_host, smtp_port, timeout=15) as server:
            server.starttls()
            server.login(smtp_user, smtp_pass)
            server.send_message(msg)
    except Exception as exc:
        if dev_log:
            print(f"[DEV RESET LINK - SMTP FALLBACK] To: {to_email} -> {reset_link} (Reason: {exc})")
            return
        raise


def _user_out(user: User) -> UserResponse:
    return UserResponse(
        id=str(user.id),
        email=user.email,
        display_name=user.display_name,
        role=user.role,
    )


def _set_refresh_cookie(response: Response, token: str, settings: Settings) -> None:
    response.set_cookie(
        COOKIE_NAME,
        token,
        httponly=True,
        secure=settings.is_production,
        samesite="lax" if not settings.is_production else "strict",
        path="/api/v1/auth",
        max_age=settings.refresh_token_days * 24 * 60 * 60,
    )


def _clear_refresh_cookie(response: Response, settings: Settings) -> None:
    response.delete_cookie(
        COOKIE_NAME,
        path="/api/v1/auth",
        httponly=True,
        secure=settings.is_production,
        samesite="lax" if not settings.is_production else "strict",
    )


async def _issue_session(
    user: User,
    db: AsyncSession,
    response: Response,
    settings: Settings,
    request: Request,
    family_id: uuid.UUID | None = None,
) -> AuthResponse:
    raw = new_refresh_token()
    row = RefreshToken(
        user_id=user.id,
        family_id=family_id or uuid.uuid4(),
        token_hash=hash_refresh_token(raw),
        expires_at=datetime.now(timezone.utc) + timedelta(days=settings.refresh_token_days),
        user_agent=(request.headers.get("user-agent") or "")[:255] or None,
    )
    db.add(row)
    await db.commit()
    _set_refresh_cookie(response, raw, settings)
    return AuthResponse(
        access_token=create_access_token(user.id, settings),
        expires_in=settings.access_token_minutes * 60,
        user=_user_out(user),
    )


@router.post(
    "/register",
    response_model=AuthResponse,
    status_code=201,
    dependencies=[Depends(RateLimiter(5, 60, "auth-register"))],
)
async def register(
    payload: RegisterRequest,
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    email = str(payload.email).strip().lower()
    existing = await db.scalar(select(User.id).where(User.email == email))
    if existing:
        raise AppError(409, "email_registered", "An account with this email already exists.")
    user = User(
        email=email,
        password_hash=hash_password(payload.password),
        display_name=payload.display_name.strip(),
    )
    db.add(user)
    try:
        await db.flush()
        result = await _issue_session(user, db, response, settings, request)
    except IntegrityError:
        await db.rollback()
        raise AppError(409, "email_registered", "An account with this email already exists.")
    return result


@router.post(
    "/login",
    response_model=AuthResponse,
    dependencies=[Depends(RateLimiter(10, 60, "auth-login"))],
)
async def login(
    payload: LoginRequest,
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    email = str(payload.email).strip().lower()
    user = await db.scalar(select(User).where(User.email == email))
    if user is None or not user.is_active or not verify_password(payload.password, user.password_hash):
        raise AppError(401, "invalid_credentials", "Email or password is incorrect.")
    user.last_seen_at = datetime.now(timezone.utc)
    return await _issue_session(user, db, response, settings, request)


@router.post(
    "/refresh",
    response_model=AuthResponse,
    dependencies=[Depends(RateLimiter(30, 60, "auth-refresh"))],
)
async def refresh_session(
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    raw_token = (request.cookies.get(COOKIE_NAME) or "").strip()
    if not raw_token:
        raise AppError(401, "missing_refresh_token", "Session expired. Please sign in again.")

    now = datetime.now(timezone.utc)
    token_hash = hash_refresh_token(raw_token)
    row = await db.scalar(select(RefreshToken).where(RefreshToken.token_hash == token_hash))
    if row is None:
        raise AppError(401, "invalid_refresh_token", "Invalid session. Please sign in again.")

    if row.revoked_at is not None:
        await db.execute(
            update(RefreshToken)
            .where(RefreshToken.family_id == row.family_id, RefreshToken.revoked_at.is_(None))
            .values(revoked_at=now)
        )
        await db.commit()
        _clear_refresh_cookie(response, settings)
        raise AppError(401, "refresh_token_reused", "Session revoked. Please sign in again.")

    if _as_utc(row.expires_at) <= now:
        row.revoked_at = now
        await db.commit()
        _clear_refresh_cookie(response, settings)
        raise AppError(401, "expired_refresh_token", "Session expired. Please sign in again.")

    user = await db.get(User, row.user_id)
    if user is None or not user.is_active:
        row.revoked_at = now
        await db.commit()
        _clear_refresh_cookie(response, settings)
        raise AppError(401, "invalid_user", "Account is inactive.")

    row.revoked_at = now
    return await _issue_session(user, db, response, settings, request, family_id=row.family_id)


@router.post("/logout")
async def logout(
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    raw_token = (request.cookies.get(COOKIE_NAME) or "").strip()
    if raw_token:
        token_hash = hash_refresh_token(raw_token)
        now = datetime.now(timezone.utc)
        await db.execute(
            update(RefreshToken)
            .where(RefreshToken.token_hash == token_hash, RefreshToken.revoked_at.is_(None))
            .values(revoked_at=now)
        )
        await db.commit()
    _clear_refresh_cookie(response, settings)
    return {"message": "Logged out."}


@router.get("/me", response_model=UserResponse)
async def me(current_user: User = Depends(get_current_user)):
    return _user_out(current_user)


@router.post(
    "/reset-password-request",
    response_model=ResetPasswordRequestResponse,
    dependencies=[Depends(RateLimiter(5, 60, "auth-reset-request"))],
)
async def reset_password_request(
    payload: ResetPasswordRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    email = str(payload.email).strip().lower()
    user = await db.scalar(select(User).where(User.email == email))
    reset_link: str | None = None

    if user and user.is_active:
        now = datetime.now(timezone.utc)
        raw_token = secrets.token_urlsafe(32)

        try:
            await db.execute(delete(PasswordResetToken).where(PasswordResetToken.user_id == user.id))
            reset_row = PasswordResetToken(
                user_id=user.id,
                token_hash=_hash_reset_token(raw_token),
                expires_at=now + timedelta(minutes=RESET_TOKEN_TTL_MINUTES),
                used_at=None,
            )
            db.add(reset_row)
            await db.commit()
        except Exception as exc:
            await db.rollback()
            raise AppError(500, "reset_token_store_failed", f"Could not create reset token: {exc}")

        frontend_url = _resolve_frontend_url(request, settings)
        reset_link = f"{frontend_url}/?token={raw_token}"

        use_emailjs_client = os.getenv("USE_EMAILJS_CLIENT", "true").strip().lower() == "true"
        if not use_emailjs_client:
            try:
                _send_reset_email(to_email=user.email, reset_link=reset_link)
                reset_link = None
            except Exception as exc:
                raise AppError(500, "reset_email_failed", f"Failed to send reset email: {exc}")

    return ResetPasswordRequestResponse(
        message="If an account with this email exists, a password reset link has been sent.",
        reset_link=reset_link,
    )


@router.post(
    "/reset-password-confirm",
    dependencies=[Depends(RateLimiter(10, 60, "auth-reset-confirm"))],
)
async def reset_password_confirm(
    payload: ResetPasswordConfirm,
    db: AsyncSession = Depends(get_db),
):
    now = datetime.now(timezone.utc)
    token_hash = _hash_reset_token(payload.token.strip())

    reset_row = await db.scalar(
        select(PasswordResetToken).where(PasswordResetToken.token_hash == token_hash)
    )
    if reset_row is None or reset_row.used_at is not None:
        raise AppError(400, "invalid_reset_token", "Invalid or already used reset token.")

    if _as_utc(reset_row.expires_at) <= now:
        raise AppError(400, "expired_reset_token", "Reset token has expired.")

    user = await db.get(User, reset_row.user_id)
    if user is None or not user.is_active:
        raise AppError(400, "invalid_reset_token", "Invalid or expired reset token.")

    user.password_hash = hash_password(payload.new_password)
    reset_row.used_at = now

    await db.execute(
        update(RefreshToken)
        .where(RefreshToken.user_id == user.id, RefreshToken.revoked_at.is_(None))
        .values(revoked_at=now)
    )

    await db.commit()
    return {"message": "Password has been reset successfully. Please log in again."}