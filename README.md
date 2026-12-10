# ARYAN.OS — Customizable AI Desktop Companion

An animated 2D talking AI desktop companion with real-time lip-sync, customizable personas & avatars, persistent SQLite memory, live web search, and commercial-safe multi-engine voice synthesis.

## Key Features

- **Customizable Companion Studio:** Switch between 4 starter companions (*Aryan, Nova, Kai, Sage*) or create unlimited custom companions with your own personality prompts, accent colors, and uploaded PNG/JPG/WebP idle & talking avatars.
- **Any AI Brain:** Works offline with **Ollama** or **LM Studio**, or plug in a BYOK API key for **OpenAI** or **OpenRouter**.
- **Commercial-Safe Voice Engines:** Local offline Windows SAPI voice, optional local Piper neural TTS, BYOK OpenAI TTS / ElevenLabs, and browser SpeechSynthesis fallback (unofficial `edge-tts` is disabled by default).
- **Persistent Long-Term Memory & Search:** SQLite (WAL mode) memory manager with in-app viewer/editor + DuckDuckGo/Wikipedia live lookup.
- **Hardened Single-Port Architecture:** Unified FastAPI/Uvicorn backend on `127.0.0.1:8000` with per-session Bearer token authentication, strict localhost CORS, payload size limits, rate limiting, and rotating file logs.

## Quick Start

```powershell
# 1. Install backend dependencies
cd aryan-os\backend
pip install -r requirements.txt

# 2. Build the production frontend
cd ..\frontend
npm install
npm run build

# 3. Launch (from repo root)
..\..\START_ARYAN_OS.bat
```

The app opens at `http://127.0.0.1:8000` in standalone desktop app mode.

## Running Automated Tests

```powershell
cd aryan-os\backend
pytest
```
