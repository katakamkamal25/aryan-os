import { useState } from "react";
import { X, RefreshCw, Play, Cpu } from "lucide-react";

const GUIDE_OLLAMA = [
  { k: "macOS / Linux", v: 'OLLAMA_ORIGINS="*" ollama serve' },
  { k: "Windows PowerShell", v: '$env:OLLAMA_ORIGINS="*"; ollama serve' },
];

export default function SettingsModal({ open, onClose, settings, onChange, onTest, testState, models, voices, onDemo }) {
  if (!open) return null;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} data-testid="settings-modal">
        <div className="modal-head">
          <span className="modal-title">LOCAL LINK CONFIG</span>
          <button className="btn-ic" onClick={onClose} data-testid="close-settings-button" aria-label="Close settings">
            <X size={17} />
          </button>
        </div>

        <div className="modal-body">
          <label className="field-label">BRAIN PROVIDER</label>
          <select
            className="field-select"
            data-testid="provider-select"
            value={settings.provider}
            onChange={(e) => {
              const p = e.target.value;
              onChange({ provider: p, baseUrl: p === "ollama" ? "http://localhost:11434" : "http://localhost:1234/v1", model: "" });
            }}
          >
            <option value="ollama">Ollama</option>
            <option value="openai">LM Studio / OpenAI-compatible</option>
          </select>

          <label className="field-label">SERVER ADDRESS</label>
          <input
            className="field-input"
            data-testid="base-url-input"
            value={settings.baseUrl}
            onChange={(e) => onChange({ baseUrl: e.target.value })}
            placeholder={settings.provider === "ollama" ? "http://localhost:11434" : "http://localhost:1234/v1"}
            spellCheck={false}
          />

          <div className="field-row">
            <div className="field-grow">
              <label className="field-label">MODEL</label>
              <select
                className="field-select"
                data-testid="model-select"
                value={settings.model}
                onChange={(e) => onChange({ model: e.target.value })}
              >
                <option value="">{models.length ? "Pick a model…" : "Test connection first…"}</option>
                {models.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
            <button className="btn-line" onClick={onTest} data-testid="test-connection-button" disabled={testState === "testing"}>
              <RefreshCw size={14} className={testState === "testing" ? "spin" : ""} />
              {testState === "testing" ? "SCANNING…" : "TEST LINK"}
            </button>
          </div>

          {testState === "fail" && (
            <div className="guide" data-testid="setup-guide">
              <div className="guide-title">THE 30-SECOND CORS FIX</div>
              <p>
                Your local AI only talks to browsers it trusts. Restart it with cross-origin calls allowed, then hit TEST
                LINK again.
              </p>
              {settings.provider === "ollama" ? (
                <>
                  <p className="guide-sub">Quit Ollama completely, then run it from a terminal:</p>
                  {GUIDE_OLLAMA.map((g) => (
                    <div key={g.k} className="guide-row">
                      <span>{g.k}</span>
                      <code>{g.v}</code>
                    </div>
                  ))}
                  <p className="guide-sub">
                    Or set the environment variable <code>OLLAMA_ORIGINS=*</code> permanently, then restart Ollama.
                  </p>
                </>
              ) : (
                <p className="guide-sub">
                  In LM Studio: open the <b>Developer</b> tab, switch <b>Enable CORS</b> on, then start the server.
                </p>
              )}
              <p className="guide-dim">
                If your browser still blocks the call, run this app on your own machine (yarn start) — then everything
                stays fully on your machine.
              </p>
            </div>
          )}

          <div className="divider" />
          <div className="field-label">
            <Cpu size={12} style={{ marginRight: 6, verticalAlign: -2 }} />
            VOICE
          </div>
          <select
            className="field-select"
            data-testid="voice-select"
            value={settings.voiceURI}
            onChange={(e) => onChange({ voiceURI: e.target.value })}
          >
            <option value="">Auto (best available)</option>
            {voices.map((v) => (
              <option key={v.voiceURI} value={v.voiceURI}>
                {v.name} — {v.lang}
              </option>
            ))}
          </select>

          <label className="field-label">
            SPEED <span className="field-val">{Number(settings.rate).toFixed(1)}x</span>
          </label>
          <input
            className="field-range"
            data-testid="rate-slider"
            type="range"
            min="0.6"
            max="1.6"
            step="0.1"
            value={settings.rate}
            onChange={(e) => onChange({ rate: e.target.value })}
          />

          <label className="field-label">
            PITCH <span className="field-val">{Number(settings.pitch).toFixed(1)}</span>
          </label>
          <input
            className="field-range"
            data-testid="pitch-slider"
            type="range"
            min="0.6"
            max="1.5"
            step="0.1"
            value={settings.pitch}
            onChange={(e) => onChange({ pitch: e.target.value })}
          />

          <button className="btn-line btn-demo-line" onClick={onDemo} data-testid="demo-line-button">
            <Play size={13} />
            RUN DEMO LINE
          </button>

          <button className="btn-primary" onClick={onClose} data-testid="save-settings-button">
            DONE
          </button>
        </div>
      </div>
    </div>
  );
}
