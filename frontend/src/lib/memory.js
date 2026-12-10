import { apiFetch } from "./api";

export async function listMemories() {
  const res = await apiFetch("/api/memory");
  if (!res.ok) throw new Error("Memory server unavailable");
  const data = await res.json();
  return data.items || [];
}

export async function saveMemory(fact, { category = "general", agent = "sage" } = {}) {
  const res = await apiFetch("/api/memory", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fact, category, agent }),
  });
  if (!res.ok) throw new Error("Failed to save memory");
  const data = await res.json();
  return data.item;
}

export async function deleteMemory(id) {
  const path = id === "all" ? "/api/memory" : `/api/memory/${encodeURIComponent(id)}`;
  const res = await apiFetch(path, { method: "DELETE" });
  if (!res.ok) throw new Error("Failed to delete memory");
}

export async function webSearch(query) {
  const res = await apiFetch(`/api/search?q=${encodeURIComponent(query)}`);
  if (!res.ok) throw new Error("Search unavailable");
  const data = await res.json();
  return data.results || [];
}

export function extractRememberFact(text) {
  const t = (text || "").trim();
  const m = t.match(
    /^(?:(?:hey\s+)?[a-z0-9_-]+[,\s]+)?(?:please\s+)?(?:remember(?:\s+that)?|save\s+(?:a\s+)?(?:note|memory)(?:\s+that)?|don'?t\s+forget(?:\s+that)?)[\s:]+(.+)$/i
  );
  if (!m) return null;
  const fact = m[1].trim().replace(/[.]+$/, "");
  return fact.length >= 3 ? fact : null;
}

export function extractSearchQuery(text, agentId) {
  const t = (text || "").trim();
  const explicit = t.match(
    /(?:search(?:\s+the\s+web)?(?:\s+for)?|look\s*up|google|find\s+info\s+(?:on|about)|research)\s+(.+)/i
  );
  if (explicit) {
    return explicit[1].replace(/[?.!]+$/, "").trim();
  }
  if (
    agentId === "sage" &&
    /\b(who\s+is|what\s+is|when\s+was|where\s+is|history\s+of|population\s+of|capital\s+of|tell\s+me\s+about)\b/i.test(t)
  ) {
    return t
      .replace(/^(?:hey\s+)?[a-z0-9_-]+[,\s]+/i, "")
      .replace(/^(?:who\s+is|what\s+is|when\s+was|where\s+is|tell\s+me\s+about|history\s+of)\s+/i, "")
      .replace(/[?.!]+$/, "")
      .trim();
  }
  return null;
}
