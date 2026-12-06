import { useCallback, useEffect, useRef, useState } from "react";
import "@/App.css";
import { Toaster } from "@/components/ui/sonner";
import { toast } from "sonner";
import AryanAvatar from "@/components/AryanAvatar";
import ChatPanel from "@/components/ChatPanel";
import SettingsModal from "@/components/SettingsModal";
import { DEFAULT_SETTINGS, loadSettings, saveSettings, streamChat, listModels } from "@/lib/localai";
import { SYSTEM_PROMPT, parseEmotion } from "@/lib/emotion";
import { speak, stopSpeaking, ttsSupported, sttSupported, loadVoices, createRecognizer } from "@/lib/speech";

const DEMO_TEXT =
  "Hey! Voice check complete. I'm Aryan, the face of your local AI. Connect me to Ollama or LM Studio and we're live.";

const errorText = (url) =>
  `Couldn't reach your local AI at ${url}. Make sure it's running and CORS is enabled — open Settings for the 30-second fix.`;

export default function App() {
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [models, setModels] = useState([]);
  const [voices, setVoices] = useState([]);
  const [connState, setConnState] = useState("unknown");
  const [testState, setTestState] = useState("idle");
  const [chat, setChat] = useState([
    {
      role: "assistant",
      content:
        "Hey, I'm Aryan — the face of your local AI. Connect me to Ollama or LM Studio in Settings, or hit the play button to hear my voice test.",
    },
  ]);
  const [status, setStatus] = useState("idle");
  const [expression, setExpression] = useState("neutral");
  const [subtitle, setSubtitle] = useState("");
  const [input, setInput] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [listening, setListening] = useState(false);
  const [micOk] = useState(sttSupported());

  const busyRef = useRef(false);
  const chatRef = useRef(chat);
  const recRef = useRef(null);
  const relaxRef = useRef(null);
  const settingsRef = useRef(settings);
  chatRef.current = chat;
  settingsRef.current = settings;

  useEffect(() => {
    setSettings(loadSettings());
    loadVoices().then(setVoices).catch(() => {});
  }, []);

  const clearRelax = () => {
    if (relaxRef.current) clearTimeout(relaxRef.current);
    relaxRef.current = null;
  };

  const scheduleRelax = useCallback(() => {
    clearRelax();
    relaxRef.current = setTimeout(() => {
      setStatus((s) => {
        if (s === "idle") setExpression("neutral");
        return s;
      });
    }, 5000);
  }, []);

  const finishReply = useCallback(
    (clean, emotion) => {
      setSubtitle(clean);
      setExpression(emotion || "neutral");
      const cfg = settingsRef.current;
      if (ttsSupported() && clean) {
        setStatus("speaking");
        speak({
          text: clean,
          voiceURI: cfg.voiceURI,
          rate: Number(cfg.rate) || 1,
          pitch: Number(cfg.pitch) || 1,
          onEnd: () => {
            setStatus("idle");
            scheduleRelax();
          },
        });
      } else {
        setStatus("idle");
        scheduleRelax();
      }
    },
    [scheduleRelax]
  );

  const send = useCallback(
    async (raw) => {
      const text = (raw ?? "").trim();
      if (!text || busyRef.current) return;
      busyRef.current = true;
      stopSpeaking();
      clearRelax();

      const withUser = [...chatRef.current, { role: "user", content: text }];
      setChat([...withUser, { role: "assistant", content: "" }]);
      setInput("");
      setSubtitle("");
      setStatus("thinking");
      setExpression("thinking");

      let acc = "";
      let parsed = { emotion: null, clean: "" };
      const onDelta = (d) => {
        acc += d;
        parsed = parseEmotion(acc);
        if (parsed.emotion) setExpression(parsed.emotion);
        setChat((c) => {
          const n = [...c];
          n[n.length - 1] = { role: "assistant", content: parsed.clean };
          return n;
        });
        setSubtitle(parsed.clean);
      };

      try {
        const cfg = settingsRef.current;
        const history = withUser.slice(-12).map(({ role, content }) => ({ role, content }));
        await streamChat(cfg, [{ role: "system", content: SYSTEM_PROMPT }, ...history], onDelta);
        setConnState("ok");
        const final = parsed.clean.trim();
        if (!final) throw new Error("empty reply");
        finishReply(final, parsed.emotion);
      } catch (e) {
        setConnState("fail");
        setExpression("tired");
        setChat((c) => {
          const n = [...c];
          n[n.length - 1] = { role: "assistant", content: errorText(settingsRef.current.baseUrl), error: true };
          return n;
        });
        setSubtitle("");
        setStatus("idle");
        toast.error("Could not reach your local AI", { description: "Check Settings for the CORS fix." });
      } finally {
        busyRef.current = false;
      }
    },
    [finishReply]
  );

  const runDemo = useCallback(async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    stopSpeaking();
    clearRelax();
    setChat((c) => [...c, { role: "assistant", content: "" }]);
    setStatus("thinking");
    setExpression("thinking");
    setSubtitle("");
    await new Promise((r) => setTimeout(r, 700));
    const words = DEMO_TEXT.split(/(\s+)/);
    let acc = "";
    for (const w of words) {
      acc += w;
      const shown = acc;
      setChat((c) => {
        const n = [...c];
        n[n.length - 1] = { role: "assistant", content: shown };
        return n;
      });
      setSubtitle(shown);
      await new Promise((r) => setTimeout(r, 26));
    }
    busyRef.current = false;
    finishReply(DEMO_TEXT, "smile");
  }, [finishReply]);

  const toggleMic = useCallback(() => {
    if (!sttSupported()) {
      toast.error("Voice input needs Chrome or Edge");
      return;
    }
    if (listening) {
      recRef.current?.stop();
      setListening(false);
      setStatus((s) => (s === "listening" ? "idle" : s));
      return;
    }
    stopSpeaking();
    clearRelax();
    const rec = createRecognizer({
      onInterim: (t) => setInput(t),
      onFinal: (t) => {
        setListening(false);
        if (t.trim()) send(t);
      },
      onEnd: () => {
        setListening(false);
        setStatus((s) => (s === "listening" ? "idle" : s));
      },
      onError: () => setListening(false),
    });
    recRef.current = rec;
    try {
      rec.start();
      setListening(true);
      setStatus("listening");
      setExpression("neutral");
    } catch (e) {
      toast.error("Microphone unavailable");
    }
  }, [listening, send]);

  const testConnection = useCallback(async () => {
    setTestState("testing");
    try {
      const list = await listModels(settingsRef.current);
      setModels(list);
      setTestState("ok");
      setConnState("ok");
      toast.success(`Connected — ${list.length} model${list.length !== 1 ? "s" : ""} found`);
      if (list.length && !settingsRef.current.model) {
        const next = { ...settingsRef.current, model: list[0] };
        setSettings(next);
        saveSettings(next);
      }
    } catch (e) {
      setTestState("fail");
      setConnState("fail");
      toast.error("Connection failed", { description: e.message });
    }
  }, []);

  const patchSettings = useCallback((patch) => {
    setSettings((s) => {
      const next = { ...s, ...patch };
      saveSettings(next);
      return next;
    });
  }, []);

  const connLabel = () => {
    if (connState === "ok" && settings.model) return `ONLINE — ${settings.model}`;
    if (connState === "fail") return "OFFLINE — NOT CONNECTED";
    if (settings.model) return `READY — ${settings.model}`;
    return "LOCAL AI — NOT CONNECTED";
  };

  return (
    <div className="app-shell">
      <div className="bg-grid" aria-hidden />
      <div className="grain" aria-hidden />

      <header className="topbar">
        <div className="brand">
          <span className="brand-mark" />
          ARYAN<span className="brand-dim">.OS</span>
        </div>
        <div className="topbar-right">
          <div className={`chip ${connState === "ok" ? "chip-on" : connState === "fail" ? "chip-off" : ""}`} data-testid="connection-chip">
            <span className="chip-dot" />
            {connLabel()}
          </div>
          <button className="btn-ic" onClick={() => setSettingsOpen(true)} data-testid="settings-button" aria-label="Settings">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.01a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
          </button>
        </div>
      </header>

      <main className="main-grid">
        <section className={`stage is-${status}`} data-testid="avatar-stage">
          <div className="hud-corner tl" /><div className="hud-corner tr" />
          <div className="hud-corner bl" /><div className="hud-corner br" />
          <div className="scanline" aria-hidden />
          <div className={`stage-glow glow-${status}`} aria-hidden />
          {status === "thinking" && <div className="scan-ring" aria-hidden />}

          <AryanAvatar status={status} expression={expression} />

          <div className={`status-line is-${status}`} data-testid="status-indicator">
            <span className="status-dot" />
            {listening ? "LISTENING" : status.toUpperCase()}
          </div>

          <div className="wave" data-testid="wave-bars">
            {Array.from({ length: 9 }).map((_, i) => (
              <span key={i} style={{ animationDelay: `${i * 90}ms` }} />
            ))}
          </div>

          {subtitle ? (
            <div className="subtitle" data-testid="subtitle-bar">
              {subtitle}
              {status === "thinking" && <span className="caret" />}
            </div>
          ) : null}

          <button className="btn-demo" onClick={runDemo} data-testid="demo-button" disabled={status !== "idle"}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><polygon points="6 3 20 12 6 21 6 3" /></svg>
            TEST VOICE
          </button>
        </section>

        <ChatPanel
          chat={chat}
          input={input}
          setInput={setInput}
          onSend={send}
          status={status}
          micOn={listening}
          micOk={micOk}
          onToggleMic={toggleMic}
        />
      </main>

      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        settings={settings}
        onChange={patchSettings}
        onTest={testConnection}
        testState={testState}
        models={models}
        voices={voices}
        onDemo={runDemo}
      />

      <Toaster position="bottom-right" theme="dark" richColors />
    </div>
  );
}
