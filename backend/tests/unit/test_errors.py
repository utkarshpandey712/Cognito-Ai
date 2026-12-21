from fastapi.testclient import TestClient

from app.main import create_app


def _client():
    app = create_app()

    @app.get("/t/{n}")
    async def typed(n: int):
        return {"n": n}

    @app.get("/boom")
    async def boom():
        raise RuntimeError("secret internal detail")

    return TestClient(app, raise_server_exceptions=False)


def test_404_uses_standard_shape():
    r = _client().get("/api/v1/nope")
    assert r.status_code == 404
    err = r.json()["error"]
    assert err["code"] == "http_404" and err["request_id"] != "-"


def test_validation_error_does_not_echo_input():
    r = _client().get("/t/not-a-number")
    assert r.status_code == 422
    body = r.json()
    assert body["error"]["code"] == "validation_error"
    assert "not-a-number" not in r.text


def test_unhandled_error_is_hidden():
    r = _client().get("/boom")
    assert r.status_code == 500
    assert r.json()["error"]["code"] == "internal_error"
    assert "secret internal detail" not in r.text
    assert r.json()["error"]["request_id"] != "-"


def test_request_id_is_propagated():
    r = _client().get("/api/v1/health", headers={"X-Request-ID": "abc12345-test"})
    assert r.headers["x-request-id"] == "abc12345-test"
