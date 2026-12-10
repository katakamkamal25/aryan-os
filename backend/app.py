"""
ARYAN.OS Companion — Unified Hardened Local Backend (FastAPI + Uvicorn).

Provides:
  - Per-session Bearer token authentication (injected into served index.html)
  - Strict localhost CORS (never wildcard *)
  - Request body size limits & sliding-window rate limiting
  - SQLite (WAL mode) persistent Memories & Custom Companion Profiles
  - Safe custom avatar image upload (PNG/JPEG/WebP magic-byte validated)
  - Commercial-safe multi-engine TTS (Windows SAPI, Piper, OpenAI/ElevenLabs BYOK, opt-in Edge)
  - Live web search (DuckDuckGo Instant Answer + Wikipedia fallback)
  - Production static frontend serving (aryan-os/frontend/build) on a single port
"""

from __future__ import annotations

import asyncio
from collections import defaultdict, deque
import hmac
import json
import logging
from logging.handlers import RotatingFileHandler
import os
from pathlib import Path
import re
import secrets
import sqlite3
import time
import urllib.parse
import urllib.request
from typing import Any, Optional

from fastapi import Depends, FastAPI, File, Header, HTTPException, Query, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

import tts_engines

# ---------------------------------------------------------------------------
# Configuration & Paths
# ---------------------------------------------------------------------------
BACKEND_DIR = Path(__file__).resolve().parent
DATA_DIR = Path(os.environ.get("COMPANION_DATA_DIR", str(BACKEND_DIR / "data")))
AVATARS_DIR = DATA_DIR / "avatars"
LOGS_DIR = BACKEND_DIR / "logs"
FRONTEND_BUILD_DIR = Path(
    os.environ.get("COMPANION_FRONTEND_BUILD", str(BACKEND_DIR.parent / "frontend" / "build"))
)

HOST = os.environ.get("COMPANION_HOST", "127.0.0.1")
PORT = int(os.environ.get("COMPANION_PORT", "8000"))
DB_PATH = Path(os.environ.get("COMPANION_DB_PATH", str(DATA_DIR / "companion.db")))
API_TOKEN = os.environ.get("COMPANION_API_TOKEN", "").strip() or secrets.token_urlsafe(32)

MAX_JSON_BYTES = 1 * 1024 * 1024       # 1 MB
MAX_UPLOAD_BYTES = 5 * 1024 * 1024     # 5 MB
RATE_LIMIT_WINDOW_SEC = 60.0
RATE_LIMIT_MAX_REQUESTS = 180

ALLOWED_ORIGINS = [
    f"http://127.0.0.1:{PORT}",
    f"http://localhost:{PORT}",
    "http://127.0.0.1:3000",
    "http://localhost:3000",
]
extra_origins = [o.strip() for o in os.environ.get("COMPANION_ALLOWED_ORIGINS", "").split(",") if o.strip()]
for origin in extra_origins:
    if origin != "*" and origin not in ALLOWED_ORIGINS:
        ALLOWED_ORIGINS.append(origin)

# Ensure directories exist
DATA_DIR.mkdir(parents=True, exist_ok=True)
AVATARS_DIR.mkdir(parents=True, exist_ok=True)
LOGS_DIR.mkdir(parents=True, exist_ok=True)

# ---------------------------------------------------------------------------
# Logging
# ---------------------------------------------------------------------------
logger = logging.getLogger("companion")
logger.setLevel(logging.INFO)
if not logger.handlers:
    fmt = logging.Formatter("%(asctime)s [%(levelname)s] %(name)s: %(message)s")
    fh = RotatingFileHandler(LOGS_DIR / "companion.log", maxBytes=2_000_000, backupCount=3, encoding="utf-8")
    fh.setFormatter(fmt)
    sh = logging.StreamHandler()
    sh.setFormatter(fmt)
    logger.addHandler(fh)
    logger.addHandler(sh)


# ---------------------------------------------------------------------------
# Database (SQLite WAL)
# ---------------------------------------------------------------------------
def get_conn() -> sqlite3.Connection:
    conn = sqlite3.connect(str(DB_PATH), timeout=5.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL;")
    conn.execute("PRAGMA busy_timeout=5000;")
    conn.execute("PRAGMA foreign_keys=ON;")
    return conn


def init_db() -> None:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    with get_conn() as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS memories (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                fact TEXT NOT NULL UNIQUE,
                category TEXT DEFAULT 'general',
                agent TEXT DEFAULT 'companion',
                created_at INTEGER NOT NULL
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS companions (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                badge TEXT NOT NULL,
                role TEXT NOT NULL,
                accent TEXT NOT NULL DEFAULT '#00f0ff',
                system_prompt TEXT NOT NULL,
                demo_text TEXT NOT NULL DEFAULT '',
                rate_offset REAL NOT NULL DEFAULT 0.0,
                pitch_offset REAL NOT NULL DEFAULT 0.0,
                voice_override TEXT NOT NULL DEFAULT '',
                avatar_idle TEXT NOT NULL DEFAULT '',
                avatar_talk TEXT NOT NULL DEFAULT '',
                created_at INTEGER NOT NULL
            )
            """
        )
        conn.commit()


# ---------------------------------------------------------------------------
# Security: Auth, Size Limits, Rate Limiting
# ---------------------------------------------------------------------------
_rate_buckets: dict[str, deque[float]] = defaultdict(deque)


def reset_rate_limiter() -> None:
    _rate_buckets.clear()


def require_auth(
    x_companion_token: Optional[str] = Header(default=None, alias="X-Companion-Token"),
    authorization: Optional[str] = Header(default=None),
) -> None:
    candidate = (x_companion_token or "").strip()
    if not candidate and authorization and authorization.lower().startswith("bearer "):
        candidate = authorization[7:].strip()
    if not candidate or not hmac.compare_digest(candidate, API_TOKEN):
        raise HTTPException(status_code=401, detail="Unauthorized: missing or invalid session token.")


def _validate_image_bytes(data: bytes) -> str:
    """Validate PNG/JPEG/WebP by magic bytes and return safe file extension."""
    if len(data) < 12:
        raise HTTPException(status_code=400, detail="File is too small to be a valid image.")
    if data[:8] == b"\x89PNG\r\n\x1a\n":
        return ".png"
    if data[:3] == b"\xff\xd8\xff":
        return ".jpg"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return ".webp"
    raise HTTPException(status_code=400, detail="Unsupported image format. Upload PNG, JPG, or WebP.")


SAFE_ID_RE = re.compile(r"^[a-z0-9][a-z0-9_-]{0,31}$")
HEX_COLOR_RE = re.compile(r"^#[0-9a-fA-F]{6}$")


# ---------------------------------------------------------------------------
# Pydantic Models
# ---------------------------------------------------------------------------
class MemoryCreate(BaseModel):
    fact: str = Field(..., min_length=1, max_length=1000)
    category: str = Field(default="general", max_length=64)
    agent: str = Field(default="companion", max_length=64)


class CompanionUpsert(BaseModel):
    id: str = Field(..., min_length=1, max_length=32)
    name: str = Field(..., min_length=1, max_length=48)
    badge: Optional[str] = Field(default=None, max_length=24)
    role: str = Field(default="AI Companion", max_length=64)
    accent: str = Field(default="#00f0ff", max_length=16)
    systemPrompt: str = Field(..., min_length=10, max_length=4000)
    demoText: str = Field(default="", max_length=500)
    rateOffset: float = Field(default=0.0, ge=-0.5, le=0.5)
    pitchOffset: float = Field(default=0.0, ge=-0.5, le=0.5)
    voiceOverride: str = Field(default="", max_length=128)


class SpeakRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=2500)
    engine: str = Field(default="auto", max_length=32)
    agent: str = Field(default="aryan", max_length=32)
    rate: float = Field(default=1.0, ge=0.5, le=2.0)
    pitch: float = Field(default=1.0, ge=0.5, le=2.0)
    voice: str = Field(default="", max_length=128)


# ---------------------------------------------------------------------------
# Web Search Helper
# ---------------------------------------------------------------------------
SEARCH_UA = "CompanionStudio/1.0 (+http://127.0.0.1)"


def _fetch_json(url: str, timeout: int = 6) -> Any:
    req = urllib.request.Request(url, headers={"User-Agent": SEARCH_UA})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8", errors="replace"))


def live_search(query: str) -> list[dict[str, str]]:
    q = (query or "").strip()[:240]
    if not q:
        return []
    results: list[dict[str, str]] = []

    try:
        ddg_url = (
            "https://api.duckduckgo.com/?q="
            + urllib.parse.quote(q)
            + "&format=json&no_html=1&skip_disambig=1"
        )
        data = _fetch_json(ddg_url, timeout=5)
        if data.get("AbstractText"):
            results.append(
                {
                    "title": data.get("Heading") or q,
                    "snippet": data["AbstractText"][:420],
                    "url": data.get("AbstractURL") or "",
                }
            )
        for topic in (data.get("RelatedTopics") or [])[:3]:
            if isinstance(topic, dict) and topic.get("Text"):
                results.append(
                    {
                        "title": topic.get("Text", "").split(" - ")[0][:80],
                        "snippet": topic.get("Text", "")[:320],
                        "url": topic.get("FirstURL") or "",
                    }
                )
    except Exception as exc:
        logger.warning("DuckDuckGo search failed for %r: %s", q, exc)

    if len(results) < 2:
        try:
            wiki_search = (
                "https://en.wikipedia.org/w/api.php?action=opensearch&search="
                + urllib.parse.quote(q)
                + "&limit=2&namespace=0&format=json"
            )
            ws = _fetch_json(wiki_search, timeout=5)
            titles = ws[1] if isinstance(ws, list) and len(ws) > 1 else []
            urls = ws[3] if isinstance(ws, list) and len(ws) > 3 else []
            for idx, title in enumerate(titles[:2]):
                sum_url = "https://en.wikipedia.org/api/rest_v1/page/summary/" + urllib.parse.quote(
                    title.replace(" ", "_")
                )
                try:
                    summary = _fetch_json(sum_url, timeout=5)
                    extract = (summary.get("extract") or "").strip()
                    if extract:
                        results.append(
                            {
                                "title": summary.get("title") or title,
                                "snippet": extract[:420],
                                "url": urls[idx] if idx < len(urls) else "",
                            }
                        )
                except Exception as exc:
                    logger.debug("Wikipedia summary failed for %r: %s", title, exc)
        except Exception as exc:
            logger.warning("Wikipedia search failed for %r: %s", q, exc)

    return results[:4]


# ---------------------------------------------------------------------------
# FastAPI Application
# ---------------------------------------------------------------------------
init_db()
app = FastAPI(title="ARYAN.OS Companion API", version="1.0.0", docs_url=None, redoc_url=None)

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=False,
    allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "X-Companion-Token", "Authorization", "X-TTS-Api-Key"],
)


@app.middleware("http")
async def security_and_limits_middleware(request: Request, call_next):
    # 1. Body size check
    content_length = request.headers.get("content-length")
    if content_length:
        try:
            size = int(content_length)
        except ValueError:
            return JSONResponse(status_code=400, content={"ok": False, "error": "Invalid Content-Length header"})
        limit = MAX_UPLOAD_BYTES if "/avatar" in request.url.path else MAX_JSON_BYTES
        if size > limit:
            return JSONResponse(
                status_code=413,
                content={"ok": False, "error": f"Payload too large (limit {limit // (1024 * 1024)} MB)."},
            )

    # 2. Sliding-window rate limit on /api/ routes
    if request.url.path.startswith("/api/") and request.url.path != "/api/health":
        client_key = request.client.host if request.client else "local"
        now = time.monotonic()
        bucket = _rate_buckets[client_key]
        while bucket and now - bucket[0] > RATE_LIMIT_WINDOW_SEC:
            bucket.popleft()
        if len(bucket) >= RATE_LIMIT_MAX_REQUESTS:
            return JSONResponse(status_code=429, content={"ok": False, "error": "Rate limit exceeded."})
        bucket.append(now)

    response = await call_next(request)

    # 3. Security headers
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "SAMEORIGIN")
    response.headers.setdefault("Referrer-Policy", "no-referrer")
    return response


# ---------------------------------------------------------------------------
# Health (unauthenticated so launcher can probe readiness)
# ---------------------------------------------------------------------------
@app.get("/api/health")
async def health():
    with get_conn() as conn:
        mem_count = conn.execute("SELECT COUNT(*) FROM memories").fetchone()[0]
        comp_count = conn.execute("SELECT COUNT(*) FROM companions").fetchone()[0]
    return {
        "ok": True,
        "version": "1.0.0",
        "memories": mem_count,
        "customCompanions": comp_count,
        "ttsEngines": tts_engines.list_engines(),
    }


# ---------------------------------------------------------------------------
# Memories API
# ---------------------------------------------------------------------------
@app.get("/api/memory", dependencies=[Depends(require_auth)])
async def get_memories(limit: int = Query(default=50, ge=1, le=200)):
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT id, fact, category, agent, created_at FROM memories ORDER BY id DESC LIMIT ?",
            (limit,),
        ).fetchall()
    return {
        "ok": True,
        "items": [
            {
                "id": r["id"],
                "fact": r["fact"],
                "category": r["category"],
                "agent": r["agent"],
                "createdAt": r["created_at"],
            }
            for r in rows
        ],
    }


@app.post("/api/memory", dependencies=[Depends(require_auth)])
async def create_memory(body: MemoryCreate):
    clean = body.fact.strip()
    if not clean:
        raise HTTPException(status_code=400, detail="Empty fact.")
    now = int(time.time())
    with get_conn() as conn:
        conn.execute(
            "INSERT OR IGNORE INTO memories (fact, category, agent, created_at) VALUES (?, ?, ?, ?)",
            (clean, body.category.strip() or "general", body.agent.strip() or "companion", now),
        )
        conn.commit()
        row = conn.execute(
            "SELECT id, fact, category, agent, created_at FROM memories WHERE fact = ?",
            (clean,),
        ).fetchone()
    return {
        "ok": True,
        "item": {
            "id": row["id"],
            "fact": row["fact"],
            "category": row["category"],
            "agent": row["agent"],
            "createdAt": row["created_at"],
        },
    }


@app.delete("/api/memory/{mem_id}", dependencies=[Depends(require_auth)])
async def delete_memory_by_id(mem_id: int):
    with get_conn() as conn:
        conn.execute("DELETE FROM memories WHERE id = ?", (mem_id,))
        conn.commit()
    return {"ok": True}


@app.delete("/api/memory", dependencies=[Depends(require_auth)])
async def clear_memories():
    with get_conn() as conn:
        conn.execute("DELETE FROM memories")
        conn.commit()
    return {"ok": True}


# ---------------------------------------------------------------------------
# Custom Companions & Avatar Upload API
# ---------------------------------------------------------------------------
def _row_to_companion(r: sqlite3.Row) -> dict[str, Any]:
    return {
        "id": r["id"],
        "name": r["name"],
        "badge": r["badge"],
        "role": r["role"],
        "accent": r["accent"],
        "systemPrompt": r["system_prompt"],
        "demoText": r["demo_text"],
        "rateOffset": r["rate_offset"],
        "pitchOffset": r["pitch_offset"],
        "voiceOverride": r["voice_override"],
        "avatarIdle": r["avatar_idle"],
        "avatarTalk": r["avatar_talk"],
        "custom": True,
        "createdAt": r["created_at"],
    }


@app.get("/api/companions", dependencies=[Depends(require_auth)])
async def list_companions():
    with get_conn() as conn:
        rows = conn.execute("SELECT * FROM companions ORDER BY created_at ASC").fetchall()
    return {"ok": True, "items": [_row_to_companion(r) for r in rows]}


@app.post("/api/companions", dependencies=[Depends(require_auth)])
async def upsert_companion(body: CompanionUpsert):
    cid = body.id.strip().lower()
    if not SAFE_ID_RE.match(cid):
        raise HTTPException(
            status_code=400,
            detail="Companion ID must be 1-32 lowercase letters, numbers, hyphens, or underscores.",
        )
    accent = body.accent.strip()
    if not HEX_COLOR_RE.match(accent):
        accent = "#00f0ff"
    badge = (body.badge or body.name).strip().upper()[:24]
    now = int(time.time())

    with get_conn() as conn:
        existing = conn.execute("SELECT avatar_idle, avatar_talk, created_at FROM companions WHERE id = ?", (cid,)).fetchone()
        avatar_idle = existing["avatar_idle"] if existing else ""
        avatar_talk = existing["avatar_talk"] if existing else ""
        created_at = existing["created_at"] if existing else now
        conn.execute(
            """
            INSERT INTO companions (
                id, name, badge, role, accent, system_prompt, demo_text,
                rate_offset, pitch_offset, voice_override, avatar_idle, avatar_talk, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
                name=excluded.name,
                badge=excluded.badge,
                role=excluded.role,
                accent=excluded.accent,
                system_prompt=excluded.system_prompt,
                demo_text=excluded.demo_text,
                rate_offset=excluded.rate_offset,
                pitch_offset=excluded.pitch_offset,
                voice_override=excluded.voice_override
            """,
            (
                cid,
                body.name.strip(),
                badge,
                body.role.strip() or "AI Companion",
                accent,
                body.systemPrompt.strip(),
                body.demoText.strip() or f"Hey! I'm {body.name.strip()}, ready whenever you are.",
                body.rateOffset,
                body.pitchOffset,
                body.voiceOverride.strip(),
                avatar_idle,
                avatar_talk,
                created_at,
            ),
        )
        conn.commit()
        row = conn.execute("SELECT * FROM companions WHERE id = ?", (cid,)).fetchone()
    return {"ok": True, "item": _row_to_companion(row)}


@app.delete("/api/companions/{companion_id}", dependencies=[Depends(require_auth)])
async def delete_companion(companion_id: str):
    cid = companion_id.strip().lower()
    if not SAFE_ID_RE.match(cid):
        raise HTTPException(status_code=400, detail="Invalid companion ID.")
    with get_conn() as conn:
        row = conn.execute("SELECT avatar_idle, avatar_talk FROM companions WHERE id = ?", (cid,)).fetchone()
        conn.execute("DELETE FROM companions WHERE id = ?", (cid,))
        conn.commit()
    if row:
        for url in (row["avatar_idle"], row["avatar_talk"]):
            if url and url.startswith("/api/avatars/"):
                fname = url.split("/")[-1]
                fpath = (AVATARS_DIR / fname).resolve()
                if fpath.parent == AVATARS_DIR.resolve() and fpath.is_file():
                    try:
                        fpath.unlink()
                    except OSError:
                        pass
    return {"ok": True}


@app.post("/api/companions/{companion_id}/avatar", dependencies=[Depends(require_auth)])
async def upload_companion_avatar(
    companion_id: str,
    slot: str = Query(default="idle", pattern="^(idle|talk)$"),
    file: UploadFile = File(...),
):
    cid = companion_id.strip().lower()
    if not SAFE_ID_RE.match(cid):
        raise HTTPException(status_code=400, detail="Invalid companion ID.")

    data = await file.read(MAX_UPLOAD_BYTES + 1)
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="Avatar image exceeds 5 MB limit.")

    ext = _validate_image_bytes(data)
    filename = f"{cid}_{slot}_{secrets.token_hex(4)}{ext}"
    target = (AVATARS_DIR / filename).resolve()
    if target.parent != AVATARS_DIR.resolve():
        raise HTTPException(status_code=400, detail="Invalid file path.")

    with get_conn() as conn:
        existing = conn.execute("SELECT id, avatar_idle, avatar_talk FROM companions WHERE id = ?", (cid,)).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Companion not found. Save the companion profile first.")
        old_url = existing["avatar_idle"] if slot == "idle" else existing["avatar_talk"]
        target.write_bytes(data)
        new_url = f"/api/avatars/{filename}"
        col = "avatar_idle" if slot == "idle" else "avatar_talk"
        conn.execute(f"UPDATE companions SET {col} = ? WHERE id = ?", (new_url, cid))
        conn.commit()
        row = conn.execute("SELECT * FROM companions WHERE id = ?", (cid,)).fetchone()

    if old_url and old_url.startswith("/api/avatars/"):
        old_path = (AVATARS_DIR / old_url.split("/")[-1]).resolve()
        if old_path.parent == AVATARS_DIR.resolve() and old_path.is_file():
            try:
                old_path.unlink()
            except OSError:
                pass

    return {"ok": True, "url": new_url, "item": _row_to_companion(row)}


@app.get("/api/avatars/{filename}")
async def serve_avatar(filename: str):
    if not re.match(r"^[a-z0-9_-]+\.(png|jpg|webp)$", filename):
        raise HTTPException(status_code=404, detail="Not found")
    fpath = (AVATARS_DIR / filename).resolve()
    if fpath.parent != AVATARS_DIR.resolve() or not fpath.is_file():
        raise HTTPException(status_code=404, detail="Not found")
    return FileResponse(fpath)


# ---------------------------------------------------------------------------
# Web Search API
# ---------------------------------------------------------------------------
@app.get("/api/search", dependencies=[Depends(require_auth)])
async def search_web(q: str = Query(..., min_length=1, max_length=240)):
    results = await asyncio.to_thread(live_search, q)
    return {"ok": True, "query": q, "results": results}


# ---------------------------------------------------------------------------
# Multi-Engine Commercial-Safe TTS API
# ---------------------------------------------------------------------------
@app.get("/api/tts/engines", dependencies=[Depends(require_auth)])
async def get_tts_engines():
    return {"ok": True, "engines": tts_engines.list_engines()}


@app.post("/api/tts/speak", dependencies=[Depends(require_auth)])
async def speak_text(
    body: SpeakRequest,
    x_tts_api_key: Optional[str] = Header(default=None, alias="X-TTS-Api-Key"),
):
    text = body.text.strip()
    if not text:
        raise HTTPException(status_code=400, detail="Empty text.")
    try:
        audio, media_type = await tts_engines.synthesize(
            text=text,
            engine=body.engine,
            agent=body.agent,
            rate=body.rate,
            pitch=body.pitch,
            voice_override=body.voice,
            api_key=x_tts_api_key or "",
        )
        return Response(content=audio, media_type=media_type)
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        logger.error("TTS synthesis failed (engine=%s): %s", body.engine, exc)
        raise HTTPException(status_code=502, detail=f"TTS error: {exc}") from exc


# ---------------------------------------------------------------------------
# Production Static Frontend Serving (with automatic session token injection)
# ---------------------------------------------------------------------------
def _render_index_html() -> Optional[str]:
    index_path = FRONTEND_BUILD_DIR / "index.html"
    if not index_path.is_file():
        return None
    html = index_path.read_text(encoding="utf-8")
    meta_tag = f'<meta name="companion-token" content="{API_TOKEN}" />'
    if 'name="companion-token"' in html:
        return html
    if "</head>" in html:
        return html.replace("</head>", f"  {meta_tag}\n</head>", 1)
    return meta_tag + html


if (FRONTEND_BUILD_DIR / "static").is_dir():
    app.mount("/static", StaticFiles(directory=str(FRONTEND_BUILD_DIR / "static")), name="static")


@app.get("/", include_in_schema=False)
async def serve_root():
    html = _render_index_html()
    if html is None:
        return JSONResponse(
            status_code=200,
            content={
                "ok": True,
                "message": "ARYAN.OS Companion API running. Build frontend (`npm run build`) to serve UI here.",
            },
        )
    return HTMLResponse(content=html, headers={"Cache-Control": "no-store"})


@app.get("/{full_path:path}", include_in_schema=False)
async def serve_spa_or_asset(full_path: str):
    if full_path.startswith("api/"):
        raise HTTPException(status_code=404, detail="API endpoint not found.")
    candidate = (FRONTEND_BUILD_DIR / full_path).resolve()
    if (
        FRONTEND_BUILD_DIR.is_dir()
        and str(candidate).startswith(str(FRONTEND_BUILD_DIR.resolve()))
        and candidate.is_file()
    ):
        return FileResponse(candidate)
    html = _render_index_html()
    if html is not None:
        return HTMLResponse(content=html, headers={"Cache-Control": "no-store"})
    raise HTTPException(status_code=404, detail="Not found.")


if __name__ == "__main__":
    import uvicorn

    logger.info("Starting ARYAN.OS Companion Server on http://%s:%d", HOST, PORT)
    uvicorn.run(app, host=HOST, port=PORT, log_level="info")
