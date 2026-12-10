import { useState } from "react";
import { X, Trash2, Plus, Brain } from "lucide-react";

export default function MemoryModal({ open, onClose, memories, onAdd, onDelete, onClearAll }) {
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);

  if (!open) return null;

  const handleAdd = async (e) => {
    e.preventDefault();
    const clean = draft.trim();
    if (!clean || saving) return;
    setSaving(true);
    try {
      await onAdd(clean);
      setDraft("");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} data-testid="memory-modal">
        <div className="modal-head">
          <span className="modal-title">
            <Brain size={15} style={{ marginRight: 8, verticalAlign: -2 }} />
            LONG-TERM MEMORY ({memories.length})
          </span>
          <button className="btn-ic" onClick={onClose} aria-label="Close memory manager">
            <X size={17} />
          </button>
        </div>

        <div className="modal-body">
          <form onSubmit={handleAdd} className="field-row" style={{ alignItems: "center" }}>
            <input
              className="field-input field-grow"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Add a fact to remember (e.g. I prefer dark roast coffee)…"
            />
            <button className="btn-line" type="submit" disabled={saving || !draft.trim()}>
              <Plus size={14} />
              SAVE
            </button>
          </form>

          <div style={{ maxHeight: 320, overflowY: "auto", display: "flex", flexDirection: "column", gap: 8, marginTop: 10 }}>
            {memories.length === 0 ? (
              <p className="guide-dim" style={{ margin: "16px 0", textAlign: "center" }}>
                No memories saved yet. Say &quot;Remember that…&quot; in chat or add one above.
              </p>
            ) : (
              memories.map((m) => (
                <div
                  key={m.id}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 10,
                    padding: "10px 12px",
                    borderRadius: 10,
                    background: "rgba(15, 23, 42, 0.7)",
                    border: "1px solid rgba(255, 255, 255, 0.08)",
                    fontSize: 13,
                  }}
                >
                  <span style={{ color: "#e2e8f0", lineHeight: 1.4 }}>{m.fact}</span>
                  <button
                    type="button"
                    className="btn-ic"
                    onClick={() => onDelete(m.id)}
                    aria-label="Delete memory"
                    title="Delete memory"
                    style={{ flexShrink: 0 }}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))
            )}
          </div>

          {memories.length > 0 && (
            <button
              type="button"
              className="btn-line"
              onClick={onClearAll}
              style={{ marginTop: 10, borderColor: "rgba(239,68,68,0.4)", color: "#fca5a5" }}
            >
              <Trash2 size={14} />
              CLEAR ALL MEMORIES
            </button>
          )}

          <button className="btn-primary" onClick={onClose}>
            DONE
          </button>
        </div>
      </div>
    </div>
  );
}
