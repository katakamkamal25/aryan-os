import { useState } from "react";
import { X, Plus, Trash2, Upload, Sparkles } from "lucide-react";

const EMPTY_FORM = {
  id: "",
  name: "",
  role: "Custom Companion",
  accent: "#38bdf8",
  systemPrompt:
    "You are a friendly, witty AI desktop companion. Start EVERY reply with one emotion tag like [smile] or [neutral], followed by 1-3 short spoken sentences. No markdown or emoji.",
  demoText: "",
  voiceOverride: "",
};

export default function CompanionStudioModal({
  open,
  onClose,
  customCompanions = [],
  onSave,
  onDelete,
  onUploadAvatar,
  onSelectCompanion,
}) {
  const [form, setForm] = useState(EMPTY_FORM);
  const [busy, setBusy] = useState(false);

  if (!open) return null;

  const slugify = (name) =>
    (name || "")
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 28);

  const handleSave = async (e) => {
    e.preventDefault();
    const id = (form.id || slugify(form.name)).trim();
    if (!id || !form.name.trim() || !form.systemPrompt.trim() || busy) return;
    setBusy(true);
    try {
      const saved = await onSave({
        ...form,
        id,
        badge: form.name.trim().toUpperCase().slice(0, 16),
      });
      if (saved) {
        setForm({
          id: saved.id,
          name: saved.name,
          role: saved.role,
          accent: saved.accent,
          systemPrompt: saved.systemPrompt,
          demoText: saved.demoText || "",
          voiceOverride: saved.voiceOverride || "",
        });
      }
    } finally {
      setBusy(false);
    }
  };

  const handleUpload = async (slot, file) => {
    if (!file || !form.id) return;
    setBusy(true);
    try {
      await onUploadAvatar(form.id, slot, file);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" style={{ maxWidth: 560 }} onClick={(e) => e.stopPropagation()} data-testid="companion-studio-modal">
        <div className="modal-head">
          <span className="modal-title">
            <Sparkles size={15} style={{ marginRight: 8, verticalAlign: -2 }} />
            COMPANION STUDIO
          </span>
          <button className="btn-ic" onClick={onClose} aria-label="Close companion studio">
            <X size={17} />
          </button>
        </div>

        <div className="modal-body">
          {customCompanions.length > 0 && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 10 }}>
              {customCompanions.map((c) => (
                <div
                  key={c.id}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 6,
                    padding: "5px 10px",
                    borderRadius: 999,
                    border: `1px solid ${c.accent}`,
                    background: "rgba(15, 23, 42, 0.8)",
                    fontSize: 12,
                  }}
                >
                  <button
                    type="button"
                    style={{ background: "none", border: 0, color: "#e2e8f0", cursor: "pointer", fontWeight: 600 }}
                    onClick={() => {
                      setForm({
                        id: c.id,
                        name: c.name,
                        role: c.role,
                        accent: c.accent,
                        systemPrompt: c.systemPrompt,
                        demoText: c.demoText || "",
                        voiceOverride: c.voiceOverride || "",
                      });
                      onSelectCompanion?.(c.id);
                    }}
                  >
                    {c.name}
                  </button>
                  <button
                    type="button"
                    style={{ background: "none", border: 0, color: "#f87171", cursor: "pointer", padding: 0 }}
                    onClick={() => onDelete(c.id)}
                    title={`Delete ${c.name}`}
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              ))}
              <button
                type="button"
                className="btn-line"
                style={{ padding: "4px 10px", fontSize: 11 }}
                onClick={() => setForm(EMPTY_FORM)}
              >
                <Plus size={12} /> NEW
              </button>
            </div>
          )}

          <form onSubmit={handleSave} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <div className="field-row">
              <div className="field-grow">
                <label className="field-label">COMPANION NAME</label>
                <input
                  className="field-input"
                  value={form.name}
                  onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                  placeholder="e.g. Luna"
                  required
                />
              </div>
              <div style={{ width: 90 }}>
                <label className="field-label">ACCENT</label>
                <input
                  className="field-input"
                  type="color"
                  value={form.accent}
                  onChange={(e) => setForm((f) => ({ ...f, accent: e.target.value }))}
                  style={{ height: 38, padding: 4 }}
                />
              </div>
            </div>

            <label className="field-label">ROLE / TAGLINE</label>
            <input
              className="field-input"
              value={form.role}
              onChange={(e) => setForm((f) => ({ ...f, role: e.target.value }))}
              placeholder="e.g. Study Buddy & Creative Partner"
            />

            <label className="field-label">PERSONALITY / SYSTEM PROMPT</label>
            <textarea
              className="field-input"
              rows={4}
              value={form.systemPrompt}
              onChange={(e) => setForm((f) => ({ ...f, systemPrompt: e.target.value }))}
              style={{ resize: "vertical", minHeight: 84 }}
              required
            />

            <button className="btn-primary" type="submit" disabled={busy || !form.name.trim()}>
              {busy ? "SAVING…" : form.id ? "UPDATE COMPANION" : "CREATE COMPANION"}
            </button>
          </form>

          {form.id ? (
            <>
              <div className="divider" />
              <div className="field-label">CUSTOM AVATAR IMAGES (PNG / JPG / WEBP, MAX 5 MB)</div>
              <div className="field-row">
                <label className="btn-line field-grow" style={{ justifyContent: "center", cursor: "pointer" }}>
                  <Upload size={13} />
                  UPLOAD IDLE AVATAR
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    style={{ display: "none" }}
                    onChange={(e) => handleUpload("idle", e.target.files?.[0])}
                  />
                </label>
                <label className="btn-line field-grow" style={{ justifyContent: "center", cursor: "pointer" }}>
                  <Upload size={13} />
                  UPLOAD TALKING AVATAR
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    style={{ display: "none" }}
                    onChange={(e) => handleUpload("talk", e.target.files?.[0])}
                  />
                </label>
              </div>
            </>
          ) : (
            <p className="guide-dim" style={{ marginTop: 8 }}>
              Create &amp; save your companion first to upload custom idle &amp; talking avatar images.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
