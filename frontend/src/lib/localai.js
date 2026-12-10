export const DEFAULT_SETTINGS = {
  provider: "ollama",
  baseUrl: "http://localhost:11434",
  apiKey: "",
  model: "",
  ttsEngine: "auto",
  ttsApiKey: "",
  ttsVoice: "",
  voiceURI: "",
  rate: 1,
  pitch: 1,
};

const KEY = "aryan.companion.settings.v2";

export function loadSettings() {
  try {
    const raw = localStorage.getItem(KEY) || localStorage.getItem("aryan.settings");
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
    detail = (await res.text()).slice(0, 180);
  } catch {}
  return `Server answered ${res.status}. ${detail}`;
}

function buildAuthHeaders(settings) {
  const headers = { "Content-Type": "application/json" };
  if (settings.provider !== "ollama" && settings.apiKey?.trim()) {
    headers.Authorization = `Bearer ${settings.apiKey.trim()}`;
  }
  return headers;
}

export async function listModels(settings) {
  const base = settings.baseUrl.replace(/\/+$/, "");
  const isOllama = settings.provider === "ollama";
  const url = isOllama ? `${base}/api/tags` : `${base}/models`;
  let res;
  try {
    const headers = {};
    if (!isOllama && settings.apiKey?.trim()) {
      headers.Authorization = `Bearer ${settings.apiKey.trim()}`;
    }
    res = await fetch(url, { headers, signal: timeoutSignal(8000) });
  } catch {
    throw new Error(`No answer from ${base} — check that your AI server is running or your API URL is valid.`);
  }
  if (!res.ok) throw new Error(await readError(res));
  const data = await res.json();
  return isOllama
    ? (data.models || []).map((m) => m.name || m.model).filter(Boolean)
    : (data.data || []).map((m) => m.id).filter(Boolean);
}

export async function streamChat(settings, messages, onDelta, opts = {}) {
  if (!settings.model) {
    throw new Error("No model selected. Open Settings, click TEST LINK, and pick a model.");
  }
  const base = settings.baseUrl.replace(/\/+$/, "");
  const isOllama = settings.provider === "ollama";
  const url = isOllama ? `${base}/api/chat` : `${base}/chat/completions`;
  const body = isOllama
    ? { model: settings.model, messages, stream: true, ...(opts.think === false ? { think: false } : {}) }
    : { model: settings.model, messages, stream: true, temperature: 0.8 };
  const headers = buildAuthHeaders(settings);

  let res;
  try {
    res = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error(`No answer from ${base} — check your AI provider settings.`);
  }
  if (!res.ok) throw new Error(await readError(res));
  if (!res.body) throw new Error("Streaming not supported by this server.");

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  let gotContent = false;
  let gotThinking = false;

  const processLine = (line) => {
    const t = line.trim();
    if (!t) return;
    if (isOllama) {
      try {
        const obj = JSON.parse(t);
        const d = obj.message?.content || "";
        if (d) {
          gotContent = true;
          onDelta(d);
        } else if (obj.message?.thinking) {
          gotThinking = true;
        }
        if (obj.error) throw new Error(obj.error);
      } catch (e) {
        if (e instanceof SyntaxError) return;
        throw e;
      }
    } else {
      if (!t.startsWith("data:")) return;
      const payload = t.slice(5).trim();
      if (payload === "[DONE]") return;
      try {
        const obj = JSON.parse(payload);
        const d = obj.choices?.[0]?.delta?.content || "";
        if (d) {
          gotContent = true;
          onDelta(d);
        }
      } catch {}
    }
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        buf += decoder.decode();
        if (buf.trim()) processLine(buf);
        break;
      }
      buf += decoder.decode(value, { stream: true });
      const lines = buf.split("\n");
      buf = lines.pop();
      for (const line of lines) {
        processLine(line);
      }
    }
  } catch (streamErr) {
    if (!gotContent && !opts.noStreamFallback) {
      const fallbackBody = isOllama
        ? { model: settings.model, messages, stream: false, ...(opts.think === false ? { think: false } : {}) }
        : { model: settings.model, messages, stream: false, temperature: 0.8 };
      const fallbackRes = await fetch(url, {
        method: "POST",
        headers,
        body: JSON.stringify(fallbackBody),
      });
      if (!fallbackRes.ok) throw new Error(await readError(fallbackRes));
      const data = await fallbackRes.json();
      const text = isOllama
        ? data.message?.content || ""
        : data.choices?.[0]?.message?.content || "";
      if (text) {
        gotContent = true;
        onDelta(text);
        return;
      }
    }
    if (!gotContent) throw streamErr;
  }

  if (isOllama && !gotContent && gotThinking && opts.think !== false) {
    return streamChat(settings, messages, onDelta, { ...opts, think: false });
  }
}
