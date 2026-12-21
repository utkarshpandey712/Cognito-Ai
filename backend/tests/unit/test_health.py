from fastapi.testclient import TestClient

from app.main import app


def test_liveness():
    r = TestClient(app).get("/api/v1/health")
    assert r.status_code == 200
    body = r.json()
    assert body["status"] == "ok" and "providers_configured" in body
    assert r.headers["x-request-id"]
    assert r.headers["x-content-type-options"] == "nosniff"


def _stub(ok: bool, err: str | None = None):
    async def f():
        return ok, err
    return f


def test_readiness_ok(monkeypatch):
    monkeypatch.setattr("app.api.v1.health.check_db", _stub(True))
    monkeypatch.setattr("app.api.v1.health.check_redis", _stub(True))
    r = TestClient(app).get("/api/v1/health/ready")
    assert r.status_code == 200 and r.json()["status"] == "ready"


def test_readiness_degraded_returns_503(monkeypatch):
    monkeypatch.setattr("app.api.v1.health.check_db", _stub(False, "ConnectionRefusedError"))
    monkeypatch.setattr("app.api.v1.health.check_redis", _stub(True))
    r = TestClient(app).get("/api/v1/health/ready")
    assert r.status_code == 503
    assert r.json()["checks"]["database"] == {"ok": False, "error": "ConnectionRefusedError"}
