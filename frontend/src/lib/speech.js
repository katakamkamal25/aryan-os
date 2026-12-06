const cleanForTTS = (t) => t.replace(/[*_#`>|]/g, "").replace(/\s+/g, " ").trim();

export const ttsSupported = () => typeof window !== "undefined" && "speechSynthesis" in window;

export function loadVoices() {
  return new Promise((resolve) => {
    if (!ttsSupported()) return resolve([]);
    const grab = () => window.speechSynthesis.getVoices();
    let v = grab();
    if (v.length) return resolve(v);
    const timer = setTimeout(() => resolve(grab()), 1500);
    window.speechSynthesis.onvoiceschanged = () => {
      clearTimeout(timer);
      resolve(grab());
    };
  });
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

export function speak({ text, voiceURI, rate = 1, pitch = 1, onEnd, onWord }) {
  if (!ttsSupported()) {
    onEnd && setTimeout(onEnd, 50);
    return;
  }
  stopSpeaking();
  const voice = pickVoice(voiceURI);
  const chunks = chunkText(cleanForTTS(text));
  let done = 0;

  const words = text.split(/\s+/).length;
  const userOnEnd = onEnd;
  let ended = false;
  const endOnce = () => {
    if (ended) return;
    ended = true;
    clearTimeout(watchdog);
    userOnEnd && userOnEnd();
  };
  const watchdog = setTimeout(endOnce, Math.max(5000, (words * 650) / Math.max(rate, 0.5)) + 1500);

  chunks.forEach((chunk, idx) => {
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
}

export function stopSpeaking() {
  if (ttsSupported()) window.speechSynthesis.cancel();
}

export const sttSupported = () =>
  typeof window !== "undefined" &&
  !!(window.SpeechRecognition || window.webkitSpeechRecognition);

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
  rec.onerror = (e) => {
    onError && onError(e.error);
    onEnd && onEnd();
  };
  rec.onend = () => onEnd && onEnd();
  return { start: () => rec.start(), stop: () => rec.stop() };
}
