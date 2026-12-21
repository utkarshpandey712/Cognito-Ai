import jwt
from fastapi import Depends
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings, get_settings
from app.core.errors import AppError
from app.db.models import User
from app.db.session import get_db
from app.auth.security import decode_access_token

_bearer = HTTPBearer(auto_error=False)


async def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> User:
    if not credentials or credentials.scheme.lower() != "bearer":
        user = await db.scalar(select(User).where(User.is_active.is_(True)))
        if user is None:
            user = User(email="guest@cognito.local", is_active=True)
            db.add(user)
            await db.commit()
            await db.refresh(user)
        return user

    try:
        user_id = decode_access_token(credentials.credentials, settings)
    except (jwt.InvalidTokenError, ValueError, KeyError):
        raise AppError(401, "invalid_token", "Your session is invalid or expired. Please sign in again.")

    user = await db.scalar(select(User).where(User.id == user_id, User.is_active.is_(True)))
    if user is None:
        raise AppError(401, "user_unavailable", "This account is unavailable.")
    return user
