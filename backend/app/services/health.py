import asyncio

from sqlalchemy import text

from app.core.redis import get_redis
from app.db.session import get_sessionmaker

TIMEOUT = 3.0


async def check_db() -> tuple[bool, str | None]:
    try:
        async with get_sessionmaker()() as session:
            await asyncio.wait_for(session.execute(text("SELECT 1")), TIMEOUT)
        return True, None
    except Exception as exc:  # report only the class name, never connection strings
        return False, exc.__class__.__name__


async def check_redis() -> tuple[bool, str | None]:
    try:
        await asyncio.wait_for(get_redis().ping(), TIMEOUT)
        return True, None
    except Exception as exc:
        return False, exc.__class__.__name__
