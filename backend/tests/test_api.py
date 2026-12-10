"""Automated security, API, and packaging tests for ARYAN.OS Companion backend."""

from __future__ import annotations

import asyncio
import importlib
from pathlib import Path
import sys

import httpx
import pytest

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

VALID_PNG = (
    b"\x89PNG\r\n\x1a\n"
    b"\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x06\x00\x00\x00\x1f\x15\xc4\x89"
    b"\x00\x00\x00\nIDATx\x9cc\x00\x01\x00\x00\x05\x00\x01\r\n-\xb4"
    b"\x00\x00\x00\x00IEND\xaeB`\x82"
)


class SyncASGIClient:
    """Thin synchronous wrapper around httpx.AsyncClient + ASGITransport (avoids Starlette portal deadlock)."""

    def __init__(self, asgi_app):
        self._app = asgi_app

    def request(self, method: str, url: str, **kwargs) -> httpx.Response:
        async def _run():
            transport = httpx.ASGITransport(app=self._app)
            async with httpx.AsyncClient(
                transport=transport, base_url="http://127.0.0.1:8000", trust_env=False
            ) as ac:
                return await ac.request(method, url, **kwargs)

        return asyncio.run(_run())

    def get(self, url: str, **kwargs):
        return self.request("GET", url, **kwargs)

    def post(self, url: str, **kwargs):
        return self.request("POST", url, **kwargs)

    def delete(self, url: str, **kwargs):
        return self.request("DELETE", url, **kwargs)

    def options(self, url: str, **kwargs):
        return self.request("OPTIONS", url, **kwargs)


@pytest.fixture()
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    build_dir = tmp_path / "build"
    build_dir.mkdir()
    (build_dir / "index.html").write_text("<!doctype html><html><head></head><body>OK</body></html>", encoding="utf-8")

    monkeypatch.setenv("COMPANION_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.setenv("COMPANION_DB_PATH", str(tmp_path / "data" / "test.db"))
    monkeypatch.setenv("COMPANION_FRONTEND_BUILD", str(build_dir))
    monkeypatch.setenv("COMPANION_API_TOKEN", "test-secret-token-123")
    monkeypatch.setenv("ALLOW_UNOFFICIAL_EDGE_TTS", "0")

    import tts_engines
    import app as companion_app

    importlib.reload(tts_engines)
    importlib.reload(companion_app)
    companion_app.reset_rate_limiter()

    return SyncASGIClient(companion_app.app)


def _auth():
    return {"X-Companion-Token": "test-secret-token-123"}


def test_health_and_token_injection(client: SyncASGIClient):
    r = client.get("/api/health")
    assert r.status_code == 200
    body = r.json()
    assert body["ok"] is True
    assert isinstance(body["ttsEngines"], list)

    root = client.get("/")
    assert root.status_code == 200
    assert '<meta name="companion-token" content="test-secret-token-123" />' in root.text


def test_auth_enforced_on_api_routes(client: SyncASGIClient):
    assert client.get("/api/memory").status_code == 401
    assert client.get("/api/memory", headers={"X-Companion-Token": "wrong"}).status_code == 401
    assert client.get("/api/memory", headers=_auth()).status_code == 200
    assert client.get("/api/memory", headers={"Authorization": "Bearer test-secret-token-123"}).status_code == 200


def test_cors_blocks_untrusted_origins(client: SyncASGIClient):
    evil = client.options(
        "/api/memory",
        headers={"Origin": "https://evil.example", "Access-Control-Request-Method": "GET"},
    )
    assert evil.headers.get("access-control-allow-origin") != "https://evil.example"
    assert evil.headers.get("access-control-allow-origin") != "*"

    good = client.options(
        "/api/memory",
        headers={"Origin": "http://127.0.0.1:8000", "Access-Control-Request-Method": "GET"},
    )
    assert good.headers.get("access-control-allow-origin") == "http://127.0.0.1:8000"


def test_payload_size_limit(client: SyncASGIClient):
    oversized = "x" * (1_100_000)
    r = client.post(
        "/api/memory",
        headers={**_auth(), "Content-Type": "application/json"},
        content=f'{{"fact":"{oversized}"}}',
    )
    assert r.status_code == 413


def test_memory_crud(client: SyncASGIClient):
    r = client.post("/api/memory", headers=_auth(), json={"fact": "User likes dark roast coffee"})
    assert r.status_code == 200
    item = r.json()["item"]
    assert item["fact"] == "User likes dark roast coffee"

    r2 = client.post("/api/memory", headers=_auth(), json={"fact": "User likes dark roast coffee"})
    assert r2.status_code == 200
    assert r2.json()["item"]["id"] == item["id"]

    listed = client.get("/api/memory", headers=_auth()).json()["items"]
    assert len(listed) == 1

    assert client.delete(f"/api/memory/{item['id']}", headers=_auth()).status_code == 200
    assert client.get("/api/memory", headers=_auth()).json()["items"] == []

    client.post("/api/memory", headers=_auth(), json={"fact": "Fact A"})
    client.post("/api/memory", headers=_auth(), json={"fact": "Fact B"})
    assert client.delete("/api/memory", headers=_auth()).status_code == 200
    assert client.get("/api/memory", headers=_auth()).json()["items"] == []


def test_custom_companion_crud_and_avatar_upload(client: SyncASGIClient):
    payload = {
        "id": "luna",
        "name": "Luna",
        "role": "Study Buddy",
        "accent": "#38bdf8",
        "systemPrompt": "You are Luna, a helpful and encouraging study companion.",
    }
    res = client.post("/api/companions", headers=_auth(), json=payload)
    assert res.status_code == 200
    assert res.json()["item"]["id"] == "luna"

    bad = client.post(
        "/api/companions/luna/avatar?slot=idle",
        headers=_auth(),
        files={"file": ("hack.png", b"not-a-real-png-file-at-all", "image/png")},
    )
    assert bad.status_code == 400

    ok = client.post(
        "/api/companions/luna/avatar?slot=idle",
        headers=_auth(),
        files={"file": ("luna.png", VALID_PNG, "image/png")},
    )
    assert ok.status_code == 200
    avatar_url = ok.json()["url"]
    assert avatar_url.startswith("/api/avatars/luna_idle_")

    served = client.get(avatar_url)
    assert served.status_code == 200
    assert served.content == VALID_PNG

    assert client.get("/api/avatars/../../app.py").status_code == 404

    assert client.delete("/api/companions/luna", headers=_auth()).status_code == 200
    assert client.get("/api/companions", headers=_auth()).json()["items"] == []


def test_tts_commercial_defaults(client: SyncASGIClient):
    engines = client.get("/api/tts/engines", headers=_auth()).json()["engines"]
    edge = next(e for e in engines if e["id"] == "edge")
    assert edge["available"] is False
    assert edge["commercialSafe"] is False

    blocked = client.post(
        "/api/tts/speak",
        headers=_auth(),
        json={"text": "Hello", "engine": "edge"},
    )
    assert blocked.status_code == 403

    no_key = client.post(
        "/api/tts/speak",
        headers=_auth(),
        json={"text": "Hello", "engine": "openai"},
    )
    assert no_key.status_code == 400
