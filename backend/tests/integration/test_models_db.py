from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import delete, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import selectinload

from app.db.models import Conversation, Message, Memory, User


def _user(email: str, **kw) -> User:
    return User(email=email, password_hash="x", **kw)


async def test_conversation_with_ordered_messages(session):
    u = _user("a@example.com")
    session.add(u)
    await session.flush()
    c = Conversation(user_id=u.id, title="Hello")
    session.add(c)
    await session.flush()
    t0 = datetime.now(timezone.utc)
    session.add_all([
        Message(conversation_id=c.id, role="assistant", content="second", created_at=t0 + timedelta(seconds=1)),
        Message(conversation_id=c.id, role="user", content="first", created_at=t0),
    ])
    await session.commit()
    got = (await session.execute(
        select(Conversation).options(selectinload(Conversation.messages)))).scalar_one()
    assert [m.content for m in got.messages] == ["first", "second"]


async def test_defaults_applied(session):
    u = _user("d@example.com")
    session.add(u)
    await session.commit()
    assert u.role == "user" and u.is_active and u.memory_enabled and u.preferences == {}


async def test_users_only_see_their_own_conversations(session):
    a, b = _user("a@example.com"), _user("b@example.com")
    session.add_all([a, b])
    await session.flush()
    session.add_all([Conversation(user_id=a.id, title="A1"), Conversation(user_id=b.id, title="B1")])
    await session.commit()
    rows = (await session.execute(select(Conversation).where(Conversation.user_id == a.id))).scalars().all()
    assert [c.title for c in rows] == ["A1"]


async def test_deleting_user_cascades(session):
    u = _user("c@example.com")
    session.add(u)
    await session.flush()
    c = Conversation(user_id=u.id)
    session.add(c)
    await session.flush()
    session.add_all([Message(conversation_id=c.id, role="user", content="hi"),
                     Memory(user_id=u.id, content="likes Python")])
    await session.commit()
    await session.execute(delete(User).where(User.id == u.id))
    await session.commit()
    for model in (Conversation, Message, Memory):
        assert (await session.execute(select(func.count()).select_from(model))).scalar_one() == 0


async def test_unique_email(session):
    session.add_all([_user("dup@example.com"), _user("dup@example.com")])
    with pytest.raises(IntegrityError):
        await session.commit()


async def test_invalid_role_rejected(session):
    session.add(_user("r@example.com", role="superuser"))
    with pytest.raises(IntegrityError):
        await session.commit()
