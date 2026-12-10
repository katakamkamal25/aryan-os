import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import "@/App.css";
import { Toaster } from "@/components/ui/sonner";
import { toast } from "sonner";
import AryanAvatar from "@/components/AryanAvatar";
import ChatPanel from "@/components/ChatPanel";
import SettingsModal from "@/components/SettingsModal";
import MemoryModal from "@/components/MemoryModal";
import CompanionStudioModal from "@/components/CompanionStudioModal";
import { DEFAULT_SETTINGS, loadSettings, saveSettings, streamChat, listModels } from "@/lib/localai";
import { parseEmotion } from "@/lib/emotion";
import {
  BUILTIN_COMPANIONS,
  BUILTIN_LIST,
  routeCompanion,
  parseHandoff,
  isHuddleRequest,
  fetchCustomCompanions,
  saveCustomCompanion,
  deleteCustomCompanion,
  uploadCompanionAvatar,
} from "@/lib/companions";
import { listMemories, saveMemory, deleteMemory, webSearch, extractRememberFact, extractSearchQuery } from "@/lib/memory";
import { speak, stopSpeaking, ttsSupported, sttSupported, loadVoices, createRecognizer, fetchTtsEngines } from "@/lib/speech";

const DEMO_TEXT =
  "Hey! Voice check complete. I'm your customizable AI desktop companion. Connect Ollama, LM Studio, or an API key and we're live!";

const errorText = (url) =>
  `Couldn't reach your AI provider at ${url}. Open Settings to check your local server or API key.`;

export default function App() {
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [models, setModels] = useState([]);
  const [voices, setVoices] = useState([]);
  const [ttsEngines, setTtsEngines] = useState([]);
  const [customCompanions, setCustomCompanions] = useState([]);
  const [connState, setConnState] = useState("unknown");
  const [testState, setTestState] = useState("idle");
  const [chat, setChat] = useState([
    {
      role: "assistant",
      agent: "aryan",
      content:
        "Hey! I'm Aryan, your customizable AI desktop companion. Switch companions, create your own in Studio, or say 'remember that...' to save long-term memories!",
    },
  ]);
  const [status, setStatus] = useState("idle");
  const [expression, setExpression] = useState("neutral");
  const [mouthLevel, setMouthLevel] = useState(null);
  const [subtitle, setSubtitle] = useState("");
  const [input, setInput] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [memoryOpen, setMemoryOpen] = useState(false);
  const [studioOpen, setStudioOpen] = useState(false);
  const [listening, setListening] = useState(false);
  const [micOk] = useState(sttSupported());
  const [activeAgentId, setActiveAgentId] = useState("aryan");
  const [autoRoute, setAutoRoute] = useState(true);
  const [huddleMode, setHuddleMode] = useState(false);
  const [memories, setMemories] = useState([]);

  const companionsMap = useMemo(() => {
    const map = { ...BUILTIN_COMPANIONS };
    for (const c of customCompanions) {
      map[c.id] = c;
    }
    return map;
  }, [customCompanions]);

  const companionsList = useMemo(
    () => [...BUILTIN_LIST, ...customCompanions],
    [customCompanions]
  );

  const busyRef = useRef(false);
  const chatRef = useRef(chat);
  const recRef = useRef(null);
  const relaxRef = useRef(null);
  const settingsRef = useRef(settings);
  const memoriesRef = useRef(memories);
  const companionsMapRef = useRef(companionsMap);
  const activeAgentRef = useRef(activeAgentId);
  const autoRouteRef = useRef(autoRoute);
  const huddleRef = useRef(huddleMode);
  const turnTokenRef = useRef(0);

  chatRef.current = chat;
  settingsRef.current = settings;
  memoriesRef.current = memories;
  companionsMapRef.current = companionsMap;
  activeAgentRef.current = activeAgentId;
  autoRouteRef.current = autoRoute;
  huddleRef.current = huddleMode;

  useEffect(() => {
    const saved = loadSettings();
    setSettings(saved);
    loadVoices().then(setVoices).catch(() => {});
    fetchTtsEngines().then(setTtsEngines).catch(() => {});
    fetchCustomCompanions().then(setCustomCompanions).catch(() => {});
    listMemories().then(setMemories).catch(() => {});

    listModels(saved)
      .then((list) => {
        setModels(list);
        if (list.length) {
          const next = { ...saved, model: saved.model || list[0] };
          setSettings(next);
          saveSettings(next);
          setConnState("ok");
        }
      })
      .catch(() => setConnState("unknown"));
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
    (clean, emotion, agentId = activeAgentRef.current, onAfterSpeak = null) => {
      setSubtitle(clean);
      setExpression(emotion || "neutral");
      const cfg = settingsRef.current;
      const agent = companionsMapRef.current[agentId] || BUILTIN_COMPANIONS.aryan;
      const done = () => {
        setMouthLevel(null);
        setStatus("idle");
        scheduleRelax();
        if (onAfterSpeak) setTimeout(onAfterSpeak, 320);
      };
      if (ttsSupported() && clean) {
        setStatus("speaking");
        setMouthLevel(0);
        speak({
          text: clean,
          agent: agentId,
          engine: cfg.ttsEngine || "auto",
          ttsApiKey: cfg.ttsApiKey || "",
          ttsVoice: agent.voiceOverride || cfg.ttsVoice || "",
          voiceURI: cfg.voiceURI,
          rate: Math.min(Math.max((Number(cfg.rate) || 1) + (agent.rateOffset || 0), 0.6), 1.8),
          pitch: Math.min(Math.max((Number(cfg.pitch) || 1) + (agent.pitchOffset || 0), 0.5), 1.8),
          onLevel: (lvl) => setMouthLevel(lvl),
          onEnd: done,
        });
      } else {
        done();
      }
    },
    [scheduleRelax]
  );

  const runAgentTurn = useCallback(
    async ({ targetId, text, baseChat, followQueue = [], depth = 0, token, sharedContext = "" }) => {
      if (token !== turnTokenRef.current) return;
      busyRef.current = true;
      const allMap = companionsMapRef.current;
      const agent = allMap[targetId] || BUILTIN_COMPANIONS.aryan;
      if (targetId !== activeAgentRef.current) {
        setActiveAgentId(targetId);
        activeAgentRef.current = targetId;
        toast.message(`${agent.name} stepped in`, { description: agent.role });
      }

      setChat([...baseChat, { role: "assistant", agent: targetId, content: "" }]);
      setSubtitle("");
      setStatus("thinking");
      setExpression("thinking");

      let acc = "";
      let parsed = { emotion: null, clean: "" };
      const onDelta = (d) => {
        if (token !== turnTokenRef.current) return;
        acc += d;
        parsed = parseEmotion(acc);
        if (parsed.emotion) setExpression(parsed.emotion);
        const shown = parsed.clean;
        setChat((c) => {
          const n = [...c];
          n[n.length - 1] = { role: "assistant", agent: targetId, content: shown };
          return n;
        });
        setSubtitle(shown);
      };

      try {
        const cfg = settingsRef.current;
        const history = baseChat.slice(-12).map((m) => ({
          role: m.role,
          content:
            m.role === "assistant" && m.agent && m.agent !== targetId
              ? `[${allMap[m.agent]?.name || "Companion"}]: ${m.content}`
              : m.content,
        }));
        if (depth > 0) {
          history.push({
            role: "user",
            content: `(Your fellow companion just spoke above. Jump in as ${agent.name} and add your ${agent.role} perspective in 1-2 short sentences.)`,
          });
        }
        const fullSystemPrompt = `${agent.systemPrompt}${sharedContext}`;
        await streamChat(cfg, [{ role: "system", content: fullSystemPrompt }, ...history], onDelta);
        if (token !== turnTokenRef.current) return;
        setConnState("ok");

        const final = parsed.clean.trim();
        if (!final) throw new Error("The model returned an empty reply — try another model in Settings.");

        const updatedChat = [...baseChat, { role: "assistant", agent: targetId, content: final }];
        setChat(updatedChat);

        let nextAgent = null;
        let nextQueue = followQueue;
        if (followQueue.length > 0) {
          nextAgent = followQueue[0];
          nextQueue = followQueue.slice(1);
        } else if (depth < 2) {
          const handoff = parseHandoff(acc);
          if (handoff && handoff !== targetId && allMap[handoff]) {
            nextAgent = handoff;
          }
        }

        busyRef.current = false;
        finishReply(
          final,
          parsed.emotion,
          targetId,
          nextAgent
            ? () =>
                runAgentTurn({
                  targetId: nextAgent,
                  text,
                  baseChat: updatedChat,
                  followQueue: nextQueue,
                  depth: depth + 1,
                  token,
                  sharedContext,
                })
            : null
        );
      } catch (e) {
        if (token !== turnTokenRef.current) return;
        const msg = e?.message || errorText(settingsRef.current.baseUrl);
        if (!settingsRef.current.model || /no model selected/i.test(msg)) {
          setConnState("unknown");
        } else {
          setConnState("fail");
        }
        setExpression("tired");
        setChat((c) => {
          const n = [...c];
          n[n.length - 1] = { role: "assistant", agent: targetId, content: msg, error: true };
          return n;
        });
        setSubtitle("");
        setStatus("idle");
        toast.error("Request failed", { description: msg });
        busyRef.current = false;
      }
    },
    [finishReply]
  );

  const send = useCallback(
    async (raw) => {
      const text = (raw ?? "").trim();
      if (!text || busyRef.current) return;
      const token = ++turnTokenRef.current;
      stopSpeaking();
      clearRelax();

      const allMap = companionsMapRef.current;
      const wantsHuddle = huddleRef.current || isHuddleRequest(text);
      const firstAgent = wantsHuddle
        ? activeAgentRef.current || "aryan"
        : routeCompanion(text, activeAgentRef.current, allMap, { autoRoute: autoRouteRef.current });

      const otherIds = Object.keys(allMap).filter((id) => id !== firstAgent).slice(0, 2);
      const followQueue = wantsHuddle ? otherIds : [];

      const withUser = [...chatRef.current, { role: "user", content: text }];
      setInput("");

      const rememberFact = extractRememberFact(text);
      if (rememberFact) {
        try {
          const savedItem = await saveMemory(rememberFact, { agent: firstAgent });
          if (savedItem) {
            setMemories((prev) => [savedItem, ...prev.filter((x) => x.id !== savedItem.id)].slice(0, 50));
            toast.success("Saved to memory", { description: rememberFact });
          }
        } catch {}
      }

      let searchContext = "";
      const searchQuery = extractSearchQuery(text, firstAgent);
      if (searchQuery) {
        try {
          const results = await webSearch(searchQuery);
          if (results.length) {
            searchContext =
              "\n\nLive web search results for reference:\n" +
              results.map((r) => `- ${r.title}: ${r.snippet}`).join("\n");
          }
        } catch {}
      }

      const memList = memoriesRef.current;
      const memoryContext = memList.length
        ? "\n\nThings you remember about the user:\n" + memList.slice(0, 12).map((m) => `- ${m.fact}`).join("\n")
        : "";

      const sharedContext = `${memoryContext}${searchContext}`;
      await runAgentTurn({
        targetId: firstAgent,
        text,
        baseChat: withUser,
        followQueue,
        depth: 0,
        token,
        sharedContext,
      });
    },
    [runAgentTurn]
  );

  const runDemo = useCallback(async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    ++turnTokenRef.current;
    stopSpeaking();
    clearRelax();
    const agentId = activeAgentRef.current;
    const agent = companionsMapRef.current[agentId] || BUILTIN_COMPANIONS.aryan;
    const demoLine = agent.demoText || DEMO_TEXT;
    setChat((c) => [...c, { role: "assistant", agent: agentId, content: "" }]);
    setStatus("thinking");
    setExpression("thinking");
    setSubtitle("");
    await new Promise((r) => setTimeout(r, 380));
    const words = demoLine.split(/(\s+)/);
    let acc = "";
    for (const w of words) {
      acc += w;
      const shown = acc;
      setChat((c) => {
        const n = [...c];
        n[n.length - 1] = { role: "assistant", agent: agentId, content: shown };
        return n;
      });
      setSubtitle(shown);
      await new Promise((r) => setTimeout(r, 22));
    }
    busyRef.current = false;
    finishReply(demoLine, "smile", agentId);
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
    } catch {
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

  const handleSaveCompanion = useCallback(async (profile) => {
    try {
      const saved = await saveCustomCompanion(profile);
      setCustomCompanions((prev) => [...prev.filter((x) => x.id !== saved.id), saved]);
      setActiveAgentId(saved.id);
      toast.success(`Saved companion "${saved.name}"`);
      return saved;
    } catch (e) {
      toast.error("Could not save companion", { description: e.message });
      return null;
    }
  }, []);

  const handleDeleteCompanion = useCallback(async (id) => {
    try {
      await deleteCustomCompanion(id);
      setCustomCompanions((prev) => prev.filter((x) => x.id !== id));
      if (activeAgentRef.current === id) setActiveAgentId("aryan");
      toast.success("Companion deleted");
    } catch (e) {
      toast.error("Delete failed", { description: e.message });
    }
  }, []);

  const handleUploadAvatar = useCallback(async (id, slot, file) => {
    try {
      const updated = await uploadCompanionAvatar(id, slot, file);
      setCustomCompanions((prev) => [...prev.filter((x) => x.id !== updated.id), updated]);
      toast.success(`Uploaded ${slot} avatar`);
    } catch (e) {
      toast.error("Avatar upload failed", { description: e.message });
    }
  }, []);

  const handleAddMemory = useCallback(async (fact) => {
    try {
      const saved = await saveMemory(fact, { agent: activeAgentRef.current });
      if (saved) {
        setMemories((prev) => [saved, ...prev.filter((x) => x.id !== saved.id)].slice(0, 50));
        toast.success("Memory saved");
      }
    } catch (e) {
      toast.error("Could not save memory", { description: e.message });
    }
  }, []);

  const handleDeleteMemory = useCallback(async (id) => {
    try {
      await deleteMemory(id);
      setMemories((prev) => prev.filter((x) => x.id !== id));
    } catch (e) {
      toast.error("Could not delete memory", { description: e.message });
    }
  }, []);

  const handleClearMemories = useCallback(async () => {
    try {
      await deleteMemory("all");
      setMemories([]);
      toast.success("All memories cleared");
    } catch (e) {
      toast.error("Could not clear memories", { description: e.message });
    }
  }, []);

  const connLabel = () => {
    if (connState === "ok" && settings.model) return `ONLINE — ${settings.model}`;
    if (connState === "fail") return "OFFLINE — NOT CONNECTED";
    if (settings.model) return `READY — ${settings.model}`;
    return "AI — NOT CONNECTED";
  };

  const activeCompanion = companionsMap[activeAgentId] || BUILTIN_COMPANIONS.aryan;

  return (
    <div className="app-shell" style={{ "--agent-accent": activeCompanion.accent }}>
      <div className="bg-grid" aria-hidden />
      <div className="grain" aria-hidden />

      <header className="topbar">
        <div className="brand">
          <span className="brand-mark" />
          ARYAN<span className="brand-dim">.OS</span>
        </div>
        <div className="topbar-right">
          <button
            className={`btn-codelab ${studioOpen ? "is-active" : ""}`}
            onClick={() => setStudioOpen(true)}
            data-testid="studio-button"
          >
            <span className="codelab-dot" />
            STUDIO
          </button>
          <button
            className={`btn-gev ${memoryOpen ? "is-active" : ""}`}
            onClick={() => setMemoryOpen(true)}
            data-testid="memory-button"
          >
            <span className="gev-dot" />
            MEMORY ({memories.length})
          </button>
          <div className={`chip ${connState === "ok" ? "chip-on" : connState === "fail" ? "chip-off" : ""}`} data-testid="connection-chip">
            <span className="chip-dot" />
            {connLabel()}
          </div>
          <button className="btn-ic" onClick={() => setSettingsOpen(true)} data-testid="settings-button" aria-label="Settings">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="3" />
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.01a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
            </svg>
          </button>
        </div>
      </header>

      <main className="main-grid">
        <section className={`stage is-${status}`} data-testid="avatar-stage">
          <div className="hud-corner tl" />
          <div className="hud-corner tr" />
          <div className="hud-corner bl" />
          <div className="hud-corner br" />
          <div className="scanline" aria-hidden />
          <div className={`stage-glow glow-${status}`} aria-hidden />
          {status === "thinking" && <div className="scan-ring" aria-hidden />}

          <div className="stage-agent-badge" data-testid="active-agent-badge">
            <span className="gang-dot" style={{ background: activeCompanion.accent, boxShadow: `0 0 10px ${activeCompanion.accent}` }} />
            <span>{activeCompanion.badge}</span>
            <span className="stage-agent-role">· {activeCompanion.role}</span>
          </div>

          <AryanAvatar status={status} expression={expression} companion={activeCompanion} mouthLevel={mouthLevel} />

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
            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
              <polygon points="6 3 20 12 6 21 6 3" />
            </svg>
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
          companions={companionsList}
          companionsMap={companionsMap}
          activeCompanion={activeCompanion}
          onSelectCompanion={(id) => {
            setActiveAgentId(id);
            activeAgentRef.current = id;
          }}
          autoRoute={autoRoute}
          onToggleAutoRoute={() => setAutoRoute((v) => !v)}
          huddleMode={huddleMode}
          onToggleHuddle={() => setHuddleMode((v) => !v)}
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
        ttsEngines={ttsEngines}
        onDemo={runDemo}
      />

      <MemoryModal
        open={memoryOpen}
        onClose={() => setMemoryOpen(false)}
        memories={memories}
        onAdd={handleAddMemory}
        onDelete={handleDeleteMemory}
        onClearAll={handleClearMemories}
      />

      <CompanionStudioModal
        open={studioOpen}
        onClose={() => setStudioOpen(false)}
        customCompanions={customCompanions}
        onSave={handleSaveCompanion}
        onDelete={handleDeleteCompanion}
        onUploadAvatar={handleUploadAvatar}
        onSelectCompanion={(id) => {
          setActiveAgentId(id);
          activeAgentRef.current = id;
        }}
      />

      <Toaster position="bottom-right" theme="dark" richColors />
    </div>
  );
}
