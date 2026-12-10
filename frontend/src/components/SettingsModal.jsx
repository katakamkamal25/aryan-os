import { X, RefreshCw, Play, Cpu, KeyRound } from "lucide-react";

const PROVIDER_DEFAULTS = {
  ollama: "http://localhost:11434",
  lmstudio: "http://localhost:1234/v1",
  openai: "https://api.openai.com/v1",
  openrouter: "https://openrouter.ai/api/v1",
};

const GUIDE_OLLAMA = [
  { k: "macOS / Linux", v: 'OLLAMA_ORIGINS="http://127.0.0.1:8000" ollama serve' },
  { k: "Windows PowerShell", v: '$env:OLLAMA_ORIGINS="http://127.0.0.1:8000"; ollama serve' },
];

export default function SettingsModal({
  open,
  onClose,
  settings,
  onChange,
  onTest,
  testState,
  models,
  voices,
  ttsEngines = [],
  onDemo,
}) {
  if (!open) return null;

  const needsLlmKey = settings.provider === "openai" || settings.provider === "openrouter";
  const needsTtsKey = settings.ttsEngine === "openai" || settings.ttsEngine === "elevenlabs";

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} data-testid="settings-modal">
        <div className="modal-head">
          <span className="modal-title">COMPANION SETTINGS</span>
          <button className="btn-ic" onClick={onClose} data-testid="close-settings-button" aria-label="Close settings">
            <X size={17} />
          </button>
        </div>

        <div className="modal-body">
          <label className="field-label">AI BRAIN PROVIDER</label>
          <select
            className="field-select"
            data-testid="provider-select"
            value={settings.provider}
            onChange={(e) => {
              const p = e.target.value;
              onChange({
                provider: p,
                baseUrl: PROVIDER_DEFAULTS[p] || "http://localhost:11434",
                model: "",
              });
            }}
          >
            <option value="ollama">Ollama (Local Free)</option>
            <option value="lmstudio">LM Studio (Local Free)</option>
            <option value="openai">OpenAI (BYOK Cloud)</option>
            <option value="openrouter">OpenRouter / OpenAI-Compatible (BYOK Cloud)</option>
          </select>

          <label className="field-label">SERVER / API ADDRESS</label>
          <input
            className="field-input"
            data-testid="base-url-input"
            value={settings.baseUrl}
            onChange={(e) => onChange({ baseUrl: e.target.value })}
            placeholder={PROVIDER_DEFAULTS[settings.provider] || "http://localhost:11434"}
            spellCheck={false}
          />

          {needsLlmKey && (
            <>
              <label className="field-label">
                <KeyRound size={12} style={{ marginRight: 6, verticalAlign: -2 }} />
                API KEY (STORED LOCALLY IN YOUR BROWSER)
              </label>
              <input
                className="field-input"
                type="password"
                value={settings.apiKey || ""}
                onChange={(e) => onChange({ apiKey: e.target.value })}
                placeholder="sk-..."
                autoComplete="off"
              />
            </>
          )}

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
            <button
              className="btn-line"
              onClick={onTest}
              data-testid="test-connection-button"
              disabled={testState === "testing"}
            >
              <RefreshCw size={14} className={testState === "testing" ? "spin" : ""} />
              {testState === "testing" ? "SCANNING…" : "TEST LINK"}
            </button>
          </div>

          {testState === "fail" && (
            <div className="guide" data-testid="setup-guide">
              <div className="guide-title">CONNECTION TROUBLESHOOTING</div>
              {settings.provider === "ollama" ? (
                <>
                  <p>Ensure Ollama is running with localhost origin allowed:</p>
                  {GUIDE_OLLAMA.map((g) => (
                    <div key={g.k} className="guide-row">
                      <span>{g.k}</span>
                      <code>{g.v}</code>
                    </div>
                  ))}
                </>
              ) : settings.provider === "lmstudio" ? (
                <p className="guide-sub">
                  In LM Studio: open the <b>Developer</b> tab, enable <b>CORS</b>, and start the local server.
                </p>
              ) : (
                <p className="guide-sub">Verify your API key and endpoint URL, then click TEST LINK again.</p>
              )}
            </div>
          )}

          <div className="divider" />
          <div className="field-label">
            <Cpu size={12} style={{ marginRight: 6, verticalAlign: -2 }} />
            VOICE ENGINE (COMMERCIAL-SAFE)
          </div>
          <select
            className="field-select"
            data-testid="tts-engine-select"
            value={settings.ttsEngine || "auto"}
            onChange={(e) => onChange({ ttsEngine: e.target.value })}
          >
            <option value="auto">Auto (Local Offline Voice → Browser Fallback)</option>
            {ttsEngines
              .filter((eng) => eng.commercialSafe || eng.available)
              .map((eng) => (
                <option key={eng.id} value={eng.id} disabled={!eng.available}>
                  {eng.label}
                  {!eng.available ? " (Not installed)" : ""}
                </option>
              ))}
          </select>

          {needsTtsKey && (
            <>
              <label className="field-label">
                {settings.ttsEngine === "openai" ? "OPENAI TTS API KEY" : "ELEVENLABS API KEY"}
              </label>
              <input
                className="field-input"
                type="password"
                value={settings.ttsApiKey || ""}
                onChange={(e) => onChange({ ttsApiKey: e.target.value })}
                placeholder="Paste your TTS API key…"
                autoComplete="off"
              />
              <label className="field-label">
                {settings.ttsEngine === "openai" ? "VOICE NAME (E.G. ONYX, NOVA, ALLOY)" : "ELEVENLABS VOICE ID"}
              </label>
              <input
                className="field-input"
                value={settings.ttsVoice || ""}
                onChange={(e) => onChange({ ttsVoice: e.target.value })}
                placeholder={settings.ttsEngine === "openai" ? "onyx" : "21m00Tcm4TlvDq8ikWAM"}
                spellCheck={false}
              />
            </>
          )}

          {(settings.ttsEngine === "browser" || settings.ttsEngine === "auto") && (
            <>
              <label className="field-label">BROWSER VOICE OVERRIDE</label>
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
            </>
          )}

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

          <button
            className="btn-line btn-demo-line"
            onClick={() => {
              onClose();
              onDemo();
            }}
            data-testid="demo-line-button"
          >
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
