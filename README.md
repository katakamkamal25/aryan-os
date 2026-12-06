# ARYAN.OS — a 2D talking avatar for your local AI

Aryan is an animated 2D character (built from a custom character design sheet) who acts
as the face and voice of **your own local AI** — Ollama or LM Studio running on your
computer.

- His mouth animates in sync while he speaks replies out loud (browser text-to-speech).
- His expression changes with the mood of the reply: smile, laugh, surprised, thinking,
  angry, tired, determined.
- He listens: press the mic and talk (browser speech recognition).
- Everything stays on your machine: the app calls your local AI directly from the
  browser. No cloud AI, no API keys, no chat data leaving your computer.

## Run it locally

```bash
# 1. generate the character sprites (one-time, needs Python + Pillow)
pip install pillow numpy
python setup_sprites.py

# 2. start the app
cd frontend
yarn install
yarn start        # opens http://localhost:3000
```

No backend needed — the frontend talks straight to your local AI server.

## Connect your AI (30 seconds)

### Ollama
1. Quit Ollama completely.
2. Start it with CORS enabled:
   - macOS / Linux: `OLLAMA_ORIGINS="*" ollama serve`
   - Windows PowerShell: `$env:OLLAMA_ORIGINS="*"; ollama serve`
3. In the app: **Settings → TEST LINK**, pick a model, done.

### LM Studio
1. Open the **Developer** tab → switch **Enable CORS** on → start the server.
2. In the app: **Settings → provider "LM Studio / OpenAI-compatible" → TEST LINK**.

## No AI yet?

Hit **TEST VOICE** on the stage — Aryan runs a full demo (streaming text, mouth sync,
expression change) so you can verify voice and animation without any AI installed.

## Repo notes

- The 2D character sprites are generated art, so this repo ships `setup_sprites.py`
  instead of the PNG binaries: it downloads each pose and converts it to a transparent
  PNG in `frontend/src/assets/` (requires an internet connection the first time).
- The FastAPI folder is optional template scaffolding and is not required to run Aryan.

## Stack

React (CRA + Tailwind), browser speechSynthesis + Web Speech API, sprite-swap animation
on chroma-keyed character art.
