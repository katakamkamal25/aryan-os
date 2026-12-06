export const DEFAULT_SETTINGS = {
  provider: "ollama",
  baseUrl: "http://localhost:11434",
  model: "",
  voiceURI: "",
  rate: 1,
  pitch: 1,
};

const KEY = "aryan.settings";

export function loadSettings() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return DEFAULT_SETTINGS;
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(s) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {}
}

const timeoutSignal = (ms) => {
  const c = new AbortController();
  setTimeout(() => c.abort(), ms);
  return c.signal;
};

async function readError(res) {
  let detail = "";
  try {
    detail = (await res.text()).slice(0, 160);
  } catch {}
  return `Server answered ${res.status}. ${detail}`;
}

export async function listModels(settings) {
  const base = settings.baseUrl.replace(/\/+$/, "");
  const isOllama = settings.provider === "ollama";
  const url = isOllama ? `${base}/api/tags` : `${base}/models`;
  let res;
  try {
    res = await fetch(url, { signal: timeoutSignal(8000) });
  } catch (e) {
    throw new Error(`No answer from ${base} — is the server running with CORS enabled?`);
  }
  if (!res.ok) throw new Error(await readError(res));
  const data = await res.json();
  return isOllama
    ? (data.models || []).map((m) => m.name || m.model).filter(Boolean)
    : (data.data || []).map((m) => m.id).filter(Boolean);
}

export async function streamChat(settings, messages, onDelta) {
  const base = settings.baseUrl.replace(/\/+$/, "");
  const isOllama = settings.provider === "ollama";
  const url = isOllama ? `${base}/api/chat` : `${base}/chat/completions`;
  const body = isOllama
    ? { model: settings.model, messages, stream: true }
    : { model: settings.model, messages, stream: true, temperature: 0.8 };

  let res;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch (e) {
    throw new Error(`No answer from ${base} — is the server running with CORS enabled?`);
  }
  if (!res.ok) throw new Error(await readError(res));
  if (!res.body) throw new Error("Streaming not supported by this server.");

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });

    if (isOllama) {
      const lines = buf.split("\n");
      buf = lines.pop();
      for (const line of lines) {
        const t = line.trim();
        if (!t) continue;
        try {
          const obj = JSON.parse(t);
          const d = obj.message?.content || "";
          if (d) onDelta(d);
          if (obj.error) throw new Error(obj.error);
        } catch (e) {
          if (e instanceof SyntaxError) continue;
          throw e;
        }
      }
    } else {
      const lines = buf.split("\n");
      buf = lines.pop();
      for (const line of lines) {
        const t = line.trim();
        if (!t.startsWith("data:")) continue;
        const payload = t.slice(5).trim();
        if (payload === "[DONE]") continue;
        try {
          const obj = JSON.parse(payload);
          const d = obj.choices?.[0]?.delta?.content || "";
          if (d) onDelta(d);
        } catch {}
      }
    }
  }
}
