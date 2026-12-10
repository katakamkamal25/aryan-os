"""
Commercial-safe multi-engine TTS dispatcher for ARYAN.OS Companion.

Supported engines:
  - sapi       : Local Windows Speech API (100% offline, commercial-safe, zero dependencies)
  - piper      : Local open-source Piper neural TTS (if `piper` binary + voice model are configured)
  - openai     : Bring-Your-Own-Key OpenAI TTS API (commercial-safe)
  - elevenlabs : Bring-Your-Own-Key ElevenLabs TTS API (commercial-safe)
  - edge       : Unofficial edge-tts (DISABLED by default; opt-in via ALLOW_UNOFFICIAL_EDGE_TTS=1)
"""

from __future__ import annotations

import asyncio
import json
import os
import platform
import shutil
import subprocess
import tempfile
import urllib.error
import urllib.request
from typing import Any

ALLOW_UNOFFICIAL_EDGE = os.environ.get("ALLOW_UNOFFICIAL_EDGE_TTS", "0").strip().lower() in ("1", "true", "yes")
PIPER_MODEL_PATH = os.environ.get("PIPER_MODEL_PATH", "").strip()

OPENAI_AGENT_VOICES = {
    "aryan": "onyx",
    "bhushan": "echo",
    "kareem": "ash",
    "antony": "fable",
}

ELEVENLABS_DEFAULT_VOICE = os.environ.get("ELEVENLABS_VOICE_ID", "21m00Tcm4TlvDq8ikWAM")  # Rachel

EDGE_AGENT_VOICES = {
    "aryan": "en-IN-PrabhatNeural",
    "bhushan": "en-GB-RyanNeural",
    "kareem": "en-US-AndrewNeural",
    "antony": "en-US-ChristopherNeural",
}


def list_engines() -> list[dict[str, Any]]:
    is_win = platform.system().lower() == "windows"
    has_piper = bool(shutil.which("piper") and PIPER_MODEL_PATH and os.path.isfile(PIPER_MODEL_PATH))
    has_edge = False
    if ALLOW_UNOFFICIAL_EDGE:
        try:
            import edge_tts  # noqa: F401
            has_edge = True
        except Exception:
            has_edge = False

    return [
        {
            "id": "sapi",
            "label": "Local Windows Voice (Offline)",
            "available": is_win,
            "requiresKey": False,
            "commercialSafe": True,
        },
        {
            "id": "piper",
            "label": "Piper Neural Voice (Local Offline)",
            "available": has_piper,
            "requiresKey": False,
            "commercialSafe": True,
        },
        {
            "id": "openai",
            "label": "OpenAI TTS (BYOK)",
            "available": True,
            "requiresKey": True,
            "commercialSafe": True,
        },
        {
            "id": "elevenlabs",
            "label": "ElevenLabs (BYOK)",
            "available": True,
            "requiresKey": True,
            "commercialSafe": True,
        },
        {
            "id": "browser",
            "label": "Browser Built-in Speech",
            "available": True,
            "requiresKey": False,
            "commercialSafe": True,
        },
        {
            "id": "edge",
            "label": "Edge TTS (Unofficial Opt-in)",
            "available": has_edge,
            "requiresKey": False,
            "commercialSafe": False,
        },
    ]


def _synth_sapi_wav(text: str, rate: float = 1.0, voice_override: str = "") -> bytes:
    if platform.system().lower() != "windows":
        raise RuntimeError("Windows SAPI TTS is only available on Windows.")

    # Map rate 0.5..2.0 -> SAPI rate -6..6
    sapi_rate = max(-6, min(6, int(round((float(rate or 1.0) - 1.0) * 6))))

    with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tf:
        wav_path = tf.name

    ps_script = r"""
param([string]$OutPath, [int]$Rate, [string]$VoiceHint)
Add-Type -AssemblyName System.Speech
$text = [Console]::In.ReadToEnd()
$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
$synth.Rate = $Rate
if ($VoiceHint) {
    try { $synth.SelectVoice($VoiceHint) } catch {}
}
$synth.SetOutputToWaveFile($OutPath)
$synth.Speak($text)
$synth.Dispose()
"""
    try:
        proc = subprocess.run(
            [
                "powershell",
                "-NoProfile",
                "-NonInteractive",
                "-Command",
                ps_script,
                "-OutPath",
                wav_path,
                "-Rate",
                str(sapi_rate),
                "-VoiceHint",
                voice_override or "",
            ],
            input=text,
            capture_output=True,
            text=True,
            timeout=15,
        )
        if proc.returncode != 0:
            raise RuntimeError(f"SAPI synthesis failed: {proc.stderr.strip()[:200]}")
        with open(wav_path, "rb") as f:
            data = f.read()
        if not data:
            raise RuntimeError("SAPI produced empty audio.")
        return data
    finally:
        try:
            os.remove(wav_path)
        except OSError:
            pass


def _synth_piper_wav(text: str) -> bytes:
    piper_bin = shutil.which("piper")
    if not piper_bin or not PIPER_MODEL_PATH or not os.path.isfile(PIPER_MODEL_PATH):
        raise RuntimeError("Piper TTS is not configured (set PIPER_MODEL_PATH and install piper).")

    with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tf:
        wav_path = tf.name

    try:
        proc = subprocess.run(
            [piper_bin, "--model", PIPER_MODEL_PATH, "--output_file", wav_path],
            input=text.encode("utf-8"),
            capture_output=True,
            timeout=15,
        )
        if proc.returncode != 0:
            raise RuntimeError(f"Piper synthesis failed: {proc.stderr.decode('utf-8', 'replace')[:200]}")
        with open(wav_path, "rb") as f:
            data = f.read()
        if not data:
            raise RuntimeError("Piper produced empty audio.")
        return data
    finally:
        try:
            os.remove(wav_path)
        except OSError:
            pass


def _synth_openai_mp3(text: str, agent: str, rate: float, api_key: str, voice_override: str = "") -> bytes:
    key = (api_key or os.environ.get("OPENAI_API_KEY", "")).strip()
    if not key:
        raise ValueError("OpenAI API key is required for OpenAI TTS.")

    voice = (voice_override or OPENAI_AGENT_VOICES.get((agent or "aryan").lower(), "onyx")).strip()
    speed = max(0.25, min(4.0, float(rate or 1.0)))
    payload = json.dumps(
        {
            "model": "gpt-4o-mini-tts",
            "input": text,
            "voice": voice,
            "speed": speed,
            "response_format": "mp3",
        }
    ).encode("utf-8")

    req = urllib.request.Request(
        "https://api.openai.com/v1/audio/speech",
        data=payload,
        headers={
            "Authorization": f"Bearer {key}",
            "Content-Type": "application/json",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            return resp.read()
    except urllib.error.HTTPError as e:
        detail = e.read().decode("utf-8", errors="replace")[:200]
        raise RuntimeError(f"OpenAI TTS error ({e.code}): {detail}") from e


def _synth_elevenlabs_mp3(text: str, api_key: str, voice_override: str = "") -> bytes:
    key = (api_key or os.environ.get("ELEVENLABS_API_KEY", "")).strip()
    if not key:
        raise ValueError("ElevenLabs API key is required for ElevenLabs TTS.")

    voice_id = (voice_override or ELEVENLABS_DEFAULT_VOICE).strip()
    payload = json.dumps(
        {
            "text": text,
            "model_id": "eleven_turbo_v2_5",
        }
    ).encode("utf-8")

    req = urllib.request.Request(
        f"https://api.elevenlabs.io/v1/text-to-speech/{voice_id}",
        data=payload,
        headers={
            "xi-api-key": key,
            "Content-Type": "application/json",
            "Accept": "audio/mpeg",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            return resp.read()
    except urllib.error.HTTPError as e:
        detail = e.read().decode("utf-8", errors="replace")[:200]
        raise RuntimeError(f"ElevenLabs TTS error ({e.code}): {detail}") from e


async def _synth_edge_mp3(text: str, agent: str, rate: float, pitch: float, voice_override: str = "") -> bytes:
    if not ALLOW_UNOFFICIAL_EDGE:
        raise PermissionError("Unofficial edge-tts is disabled by default. Set ALLOW_UNOFFICIAL_EDGE_TTS=1 to opt in.")
    import io
    import edge_tts

    voice = voice_override or EDGE_AGENT_VOICES.get((agent or "aryan").lower(), EDGE_AGENT_VOICES["aryan"])
    pct = max(-45, min(80, int(round((float(rate or 1.0) - 1.0) * 100))))
    hz = max(-30, min(30, int(round((float(pitch or 1.0) - 1.0) * 40))))
    comm = edge_tts.Communicate(text=text, voice=voice, rate=f"{pct:+d}%", pitch=f"{hz:+d}Hz")
    buf = io.BytesIO()
    async for chunk in comm.stream():
        if chunk.get("type") == "audio":
            buf.write(chunk["data"])
    return buf.getvalue()


async def synthesize(
    *,
    text: str,
    engine: str = "auto",
    agent: str = "aryan",
    rate: float = 1.0,
    pitch: float = 1.0,
    voice_override: str = "",
    api_key: str = "",
) -> tuple[bytes, str]:
    """Return (audio_bytes, media_type)."""
    chosen = (engine or "auto").strip().lower()
    if chosen == "auto":
        if shutil.which("piper") and PIPER_MODEL_PATH and os.path.isfile(PIPER_MODEL_PATH):
            chosen = "piper"
        elif platform.system().lower() == "windows":
            chosen = "sapi"
        else:
            raise RuntimeError("No local server TTS engine available; use browser speech or BYOK TTS.")

    if chosen == "sapi":
        audio = await asyncio.to_thread(_synth_sapi_wav, text, rate, voice_override)
        return audio, "audio/wav"
    if chosen == "piper":
        audio = await asyncio.to_thread(_synth_piper_wav, text)
        return audio, "audio/wav"
    if chosen == "openai":
        audio = await asyncio.to_thread(_synth_openai_mp3, text, agent, rate, api_key, voice_override)
        return audio, "audio/mpeg"
    if chosen == "elevenlabs":
        audio = await asyncio.to_thread(_synth_elevenlabs_mp3, text, api_key, voice_override)
        return audio, "audio/mpeg"
    if chosen == "edge":
        audio = await _synth_edge_mp3(text, agent, rate, pitch, voice_override)
        return audio, "audio/mpeg"

    raise ValueError(f"Unsupported TTS engine: {chosen}")
