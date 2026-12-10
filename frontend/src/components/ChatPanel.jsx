import { useEffect, useRef } from "react";

export default function ChatPanel({
  chat,
  input,
  setInput,
  onSend,
  status,
  micOn,
  micOk,
  onToggleMic,
  companions = [],
  companionsMap = {},
  activeCompanion,
  onSelectCompanion,
  autoRoute,
  onToggleAutoRoute,
  huddleMode,
  onToggleHuddle,
}) {
  const listRef = useRef(null);

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [chat, input]);

  const busy = status === "thinking" || status === "speaking";

  const submit = (e) => {
    e.preventDefault();
    if (!busy) onSend(input);
  };

  return (
    <section className="chat-panel" data-testid="chat-panel">
      <div className="chat-head">
        <span className="chat-title">CONVERSATION</span>
        <span className="chat-count">{chat.length} MSG</span>
      </div>

      {companions.length ? (
        <div className="gang-bar" data-testid="companion-switcher">
          <div className="gang-pills">
            {companions.map((member) => {
              const active = activeCompanion?.id === member.id;
              return (
                <button
                  key={member.id}
                  type="button"
                  className={`gang-pill ${active ? "is-active" : ""}`}
                  style={active ? { borderColor: member.accent, color: member.accent } : undefined}
                  onClick={() => onSelectCompanion?.(member.id)}
                  title={`${member.name} — ${member.role}`}
                >
                  <span
                    className="gang-dot"
                    style={{
                      background: member.accent,
                      boxShadow: active ? `0 0 8px ${member.accent}` : "none",
                    }}
                  />
                  {member.badge}
                </button>
              );
            })}
          </div>
          <div className="gang-modes">
            <button
              type="button"
              className={`gang-auto ${huddleMode ? "is-huddle" : ""}`}
              onClick={onToggleHuddle}
              title="Group Huddle: companions respond and collaborate in sequence"
            >
              HUDDLE
            </button>
            <button
              type="button"
              className={`gang-auto ${autoRoute ? "is-on" : ""}`}
              onClick={onToggleAutoRoute}
              title="Automatically switch to the best companion for your request"
            >
              AUTO
            </button>
          </div>
        </div>
      ) : null}

      <div className="messages" ref={listRef} data-testid="message-list">
        {chat.map((m, i) => {
          const speaker =
            m.role === "assistant"
              ? companionsMap[m.agent] || activeCompanion || { badge: "AI", accent: "#00f0ff" }
              : null;
          return (
            <div
              key={i}
              className={`msg ${m.role === "user" ? "user" : "assistant"} ${m.error ? "error" : ""}`}
              data-testid={m.role === "user" ? "message-user" : "message-assistant"}
            >
              <div className="msg-meta" style={speaker ? { color: speaker.accent } : undefined}>
                {m.role === "user" ? "YOU" : speaker.badge}
              </div>
              <div className="msg-body">{m.content || "…"}</div>
            </div>
          );
        })}
        {input && micOn ? (
          <div className="msg user interim" data-testid="message-interim">
            <div className="msg-meta">YOU — LIVE MIC</div>
            <div className="msg-body">{input}</div>
          </div>
        ) : null}
      </div>

      <form className="composer" onSubmit={submit}>
        <button
          type="button"
          className={`btn-ic btn-mic ${micOn ? "mic-active" : ""} ${!micOk ? "mic-disabled" : ""}`}
          onClick={onToggleMic}
          data-testid="mic-button"
          aria-label={micOn ? "Stop microphone" : "Start microphone"}
          title={micOk ? "Voice input" : "Voice input needs Chrome or Edge"}
        >
          {micOn ? (
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <rect x="9" y="2" width="6" height="12" rx="2" fill="currentColor" stroke="none" />
              <path d="M5 10v1a7 7 0 0 0 14 0v-1M12 19v3" />
            </svg>
          ) : (
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <rect x="9" y="2" width="6" height="12" rx="2" />
              <path d="M5 10v1a7 7 0 0 0 14 0v-1M12 19v3" />
            </svg>
          )}
        </button>
        <input
          className="chat-input"
          data-testid="chat-input"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={
            busy
              ? `${activeCompanion?.name || "Companion"} is responding…`
              : micOn
                ? "Speak or type…"
                : `Talk to ${activeCompanion?.name || "Aryan"}…`
          }
          autoFocus
        />
        <button
          className="btn-ic btn-send"
          type="submit"
          data-testid="chat-send-button"
          disabled={busy || !input.trim()}
          aria-label="Send"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M22 2 11 13M22 2l-7 20-4-9-9-4 20-7z" />
          </svg>
        </button>
      </form>
    </section>
  );
}
