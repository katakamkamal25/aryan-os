import { apiFetch } from "./api";

const EMOJI_RE = /(?:\p{Extended_Pictographic}|\uFE0F|\u200D|\u20E3)/gu;
const cleanForTTS = (t) =>
  t
    .replace(EMOJI_RE, "")
    .replace(/[*_#`>|]/g, "")
    .replace(/\s+/g, " ")
    .trim();

let activeAudio = null;
let activeAudioUrl = null;
let activeAbort = null;
let activeRaf = null;
let activeSource = null;
let sharedAudioCtx = null;

function getAudioContext() {
  if (typeof window === "undefined") return null;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedAudioCtx) sharedAudioCtx = new Ctx();
  if (sharedAudioCtx.state === "suspended") {
    sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

function stopServerAudio() {
  if (activeRaf) {
    cancelAnimationFrame(activeRaf);
    activeRaf = null;
  }
  if (activeSource) {
    try {
      activeSource.disconnect();
    } catch {}
    activeSource = null;
  }
  if (activeAbort) {
    try {
      activeAbort.abort();
    } catch {}
    activeAbort = null;
  }
  if (activeAudio) {
    try {
      activeAudio.pause();
      activeAudio.onended = null;
      activeAudio.onerror = null;
      activeAudio.src = "";
    } catch {}
    activeAudio = null;
  }
  if (activeAudioUrl) {
    try {
      URL.revokeObjectURL(activeAudioUrl);
    } catch {}
    activeAudioUrl = null;
  }
}

export const ttsSupported = () => typeof window !== "undefined" && ("Audio" in window || "speechSynthesis" in window);

export function loadVoices() {
  return new Promise((resolve) => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return resolve([]);
    const grab = () => window.speechSynthesis.getVoices();
    let v = grab();
    if (v.length) return resolve(v);
    const timer = setTimeout(() => {
      window.speechSynthesis.onvoiceschanged = null;
      resolve(grab());
    }, 1500);
    window.speechSynthesis.onvoiceschanged = () => {
      clearTimeout(timer);
      window.speechSynthesis.onvoiceschanged = null;
      resolve(grab());
    };
  });
}

export async function fetchTtsEngines() {
  const res = await apiFetch("/api/tts/engines");
  if (!res.ok) return [];
  const data = await res.json();
  return data.engines || [];
}

const scoreVoice = (v) => {
  const n = `${v.name} ${v.lang}`.toLowerCase();
  if (v.lang?.startsWith("en")) {
    if (/google uk english male|daniel|arthur|oliver/.test(n)) return 5;
    if (/google us english|samantha|alex/.test(n)) return 4;
    if (!v.localService) return 3;
    return 2;
  }
  return 1;
};

function pickVoice(voiceURI) {
  const all = window.speechSynthesis.getVoices();
  if (voiceURI) {
    const found = all.find((v) => v.voiceURI === voiceURI);
    if (found) return found;
  }
  return [...all].sort((a, b) => scoreVoice(b) - scoreVoice(a))[0];
}

const chunkText = (text) => {
  const parts = text.match(/[^.!?]+[.!?]*\s*/g) || [text];
  const out = [];
  let cur = "";
  for (const p of parts) {
    if ((cur + p).length > 170 && cur) {
      out.push(cur.trim());
      cur = p;
    } else cur += p;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
};

function speakBrowser({ cleaned, voiceURI, rate = 1, pitch = 1, onEnd, onWord }) {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) {
    onEnd && setTimeout(onEnd, 50);
    return;
  }
  const chunks = chunkText(cleaned);
  if (!chunks.length) {
    onEnd && setTimeout(onEnd, 50);
    return;
  }
  const wasBusy = window.speechSynthesis.speaking || window.speechSynthesis.pending;
  if (wasBusy) window.speechSynthesis.cancel();
  const voice = pickVoice(voiceURI);
  let done = 0;

  const words = cleaned.split(/\s+/).length;
  const userOnEnd = onEnd;
  let ended = false;
  const endOnce = () => {
    if (ended) return;
    ended = true;
    clearTimeout(watchdog);
    userOnEnd && userOnEnd();
  };
  const watchdog = setTimeout(endOnce, Math.max(5000, (words * 650) / Math.max(rate, 0.5)) + 1500);

  const enqueue = () => {
    chunks.forEach((chunk) => {
      const u = new SpeechSynthesisUtterance(chunk);
      if (voice) u.voice = voice;
      u.rate = Math.min(Math.max(rate, 0.5), 2);
      u.pitch = Math.min(Math.max(pitch, 0), 2);
      if (onWord) u.onboundary = onWord;
      u.onend = () => {
        done += 1;
        if (done === chunks.length) endOnce();
      };
      u.onerror = () => {
        done += 1;
        if (done === chunks.length) endOnce();
      };
      window.speechSynthesis.speak(u);
    });
  };

  if (wasBusy) setTimeout(enqueue, 50);
  else enqueue();
}

export function speak({
  text,
  agent = "aryan",
  engine = "auto",
  ttsApiKey = "",
  ttsVoice = "",
  voiceURI = "",
  rate = 1,
  pitch = 1,
  onEnd,
  onWord,
  onLevel,
}) {
  const cleaned = cleanForTTS(text || "");
  if (!cleaned) {
    onEnd && setTimeout(onEnd, 50);
    return;
  }
  stopSpeaking();

  // Direct browser TTS mode
  if (engine === "browser" || (engine === "auto" && voiceURI)) {
    onLevel && onLevel(null);
    speakBrowser({ cleaned, voiceURI, rate, pitch, onEnd, onWord });
    return;
  }

  // Server-side commercial-safe TTS (SAPI, Piper, OpenAI BYOK, ElevenLabs BYOK) with automatic browser fallback
  const controller = new AbortController();
  activeAbort = controller;
  const timeout = setTimeout(() => controller.abort(), 15000);

  const headers = { "Content-Type": "application/json" };
  if (ttsApiKey?.trim()) {
    headers["X-TTS-Api-Key"] = ttsApiKey.trim();
  }

  apiFetch("/api/tts/speak", {
    method: "POST",
    headers,
    body: JSON.stringify({
      text: cleaned,
      engine,
      agent,
      rate,
      pitch,
      voice: ttsVoice || "",
    }),
    signal: controller.signal,
  })
    .then((res) => {
      clearTimeout(timeout);
      if (!res.ok) throw new Error(`Voice server ${res.status}`);
      return res.blob();
    })
    .then((blob) => {
      if (controller.signal.aborted) return;
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      activeAudio = audio;
      activeAudioUrl = url;

      let analyser = null;
      let timeData = null;
      if (onLevel) {
        try {
          const ctx = getAudioContext();
          if (ctx) {
            const src = ctx.createMediaElementSource(audio);
            analyser = ctx.createAnalyser();
            analyser.fftSize = 256;
            analyser.smoothingTimeConstant = 0.3;
            src.connect(analyser);
            analyser.connect(ctx.destination);
            activeSource = src;
            timeData = new Uint8Array(analyser.fftSize);
          }
        } catch {
          analyser = null;
        }
      }

      const pumpLevel = () => {
        if (!analyser || activeAudio !== audio || audio.paused || audio.ended) return;
        analyser.getByteTimeDomainData(timeData);
        let sumSq = 0;
        for (let i = 0; i < timeData.length; i++) {
          const norm = (timeData[i] - 128) / 128;
          sumSq += norm * norm;
        }
        const rms = Math.sqrt(sumSq / timeData.length);
        const level = rms < 0.022 ? 0 : Math.min(1, (rms - 0.022) * 7.5);
        onLevel(level);
        activeRaf = requestAnimationFrame(pumpLevel);
      };

      let finished = false;
      const finish = () => {
        if (finished) return;
        finished = true;
        onLevel && onLevel(0);
        if (activeAudio === audio) stopServerAudio();
        onEnd && onEnd();
      };
      audio.onended = finish;
      audio.onerror = () => {
        if (finished) return;
        finished = true;
        onLevel && onLevel(null);
        if (activeAudio === audio) stopServerAudio();
        speakBrowser({ cleaned, voiceURI, rate, pitch, onEnd, onWord });
      };
      audio
        .play()
        .then(() => {
          if (analyser && activeAudio === audio) {
            onLevel(0);
            activeRaf = requestAnimationFrame(pumpLevel);
          } else {
            onLevel && onLevel(null);
          }
        })
        .catch(() => {
          if (finished) return;
          finished = true;
          onLevel && onLevel(null);
          if (activeAudio === audio) stopServerAudio();
          speakBrowser({ cleaned, voiceURI, rate, pitch, onEnd, onWord });
        });
    })
    .catch(() => {
      clearTimeout(timeout);
      if (controller.signal.aborted) return;
      onLevel && onLevel(null);
      speakBrowser({ cleaned, voiceURI, rate, pitch, onEnd, onWord });
    });
}

export function stopSpeaking() {
  stopServerAudio();
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    window.speechSynthesis.cancel();
  }
}

export const sttSupported = () =>
  typeof window !== "undefined" && !!(window.SpeechRecognition || window.webkitSpeechRecognition);

export function createRecognizer({ lang = "en-US", onInterim, onFinal, onEnd, onError }) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const rec = new SR();
  rec.lang = lang;
  rec.interimResults = true;
  rec.continuous = false;
  rec.maxAlternatives = 1;
  rec.onresult = (e) => {
    let interim = "";
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i];
      if (r.isFinal) onFinal && onFinal(r[0].transcript);
      else interim += r[0].transcript;
    }
    if (interim) onInterim && onInterim(interim);
  };
  let ended = false;
  const finish = () => {
    if (ended) return;
    ended = true;
    onEnd && onEnd();
  };
  rec.onerror = (e) => {
    onError && onError(e.error);
    finish();
  };
  rec.onend = finish;
  return { start: () => rec.start(), stop: () => rec.stop() };
}
