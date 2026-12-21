from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient

from app.core.errors import register_error_handlers
from app.core.rate_limit import RateLimiter
from app.core.redis import get_redis


class FakeRedis:
    def __init__(self):
        self.n = 0

    async def incr(self, key):
        self.n += 1
        return self.n

    async def expire(self, key, seconds):
        return True

    async def ttl(self, key):
        return 30


class BrokenRedis:
    async def incr(self, key):
        raise ConnectionError("down")


def _app(redis):
    app = FastAPI()
    register_error_handlers(app)
    app.dependency_overrides[get_redis] = lambda: redis

    @app.get("/x", dependencies=[Depends(RateLimiter(2, 60, "t"))])
    async def x():
        return {"ok": True}

    return TestClient(app)


def test_blocks_after_limit():
    c = _app(FakeRedis())
    assert c.get("/x").status_code == 200
    assert c.get("/x").status_code == 200
    r = c.get("/x")
    assert r.status_code == 429
    assert r.headers["retry-after"] == "30"
    assert r.json()["error"]["code"] == "rate_limited"


def test_fails_open_when_redis_down():
    c = _app(BrokenRedis())
    assert all(c.get("/x").status_code == 200 for _ in range(5))
