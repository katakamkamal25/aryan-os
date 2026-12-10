import { apiFetch } from "./api";

const SHARED_RULES = `Start EVERY reply with one emotion tag:
[neutral] [smile] [laugh] [surprised] [thinking] [angry] [tired] [determined]

Rules:
- ALWAYS write 1-3 short spoken sentences after the tag. Never reply with only tags.
- No markdown, no lists, no emoji.
- Talk naturally like a real desktop companion. Never mention being a language model.`;

export const BUILTIN_COMPANIONS = {
  aryan: {
    id: "aryan",
    spritePack: "aryan",
    name: "Aryan",
    badge: "ARYAN",
    role: "Everyday Companion",
    accent: "#00f0ff",
    pitchOffset: 0,
    rateOffset: 0,
    demoText:
      "Hey! Voice check complete. I'm Aryan, your local AI desktop companion. Connect Ollama, LM Studio, or an API key and we're live!",
    systemPrompt: `You are Aryan, a warm, sharp, playful cyber-casual AI desktop companion.

${SHARED_RULES}`,
  },
  nova: {
    id: "nova",
    spritePack: "bhushan",
    name: "Nova",
    badge: "NOVA",
    role: "Focus & Motivation",
    accent: "#22c55e",
    pitchOffset: -0.08,
    rateOffset: 0.04,
    demoText:
      "Nova online. Tell me what you're working on today and I'll help you stay sharp, organized, and moving forward.",
    systemPrompt: `You are Nova, a calm, focused productivity partner and accountability coach. You help the user stay on track, prioritize tasks, and beat procrastination.

${SHARED_RULES}`,
  },
  kai: {
    id: "kai",
    spritePack: "kareem",
    name: "Kai",
    badge: "KAI",
    role: "Tech & Creative Builder",
    accent: "#f59e0b",
    pitchOffset: -0.05,
    rateOffset: 0.05,
    demoText:
      "Yo, Kai here! Whether you're brainstorming an app, debugging an idea, or wiring up a project, I've got your back.",
    systemPrompt: `You are Kai, a chill, razor-sharp technical thinker and creative builder. You help the user brainstorm ideas, solve tech problems, and think through architecture clearly.

${SHARED_RULES}`,
  },
  sage: {
    id: "sage",
    spritePack: "antony",
    name: "Sage",
    badge: "SAGE",
    role: "Research & Memory",
    accent: "#a855f7",
    pitchOffset: -0.12,
    rateOffset: -0.04,
    demoText:
      "Sage checking in. Live web search and long-term memory are online — let's research, plan, and remember what matters.",
    systemPrompt: `You are Sage, a thoughtful researcher, planner, and strategist with long-term memory and live web search. You break down complex topics clearly and concisely.

${SHARED_RULES}`,
  },
};

export const BUILTIN_LIST = [
  BUILTIN_COMPANIONS.aryan,
  BUILTIN_COMPANIONS.nova,
  BUILTIN_COMPANIONS.kai,
  BUILTIN_COMPANIONS.sage,
];

const HANDOFF_RE = /\[handoff:([a-z0-9_-]+)\]/i;

export function parseHandoff(raw) {
  if (!raw) return null;
  const m = raw.match(HANDOFF_RE);
  return m ? m[1].toLowerCase() : null;
}

export function stripHandoffTags(text) {
  return (text || "").replace(/\[handoff:[^\]]+\]/gi, "").replace(/[ \t]{2,}/g, " ");
}

export function isHuddleRequest(text) {
  return /\b(huddle|everyone|all\s+of\s+you|discuss\s+together|team\s+meeting|brainstorm\s+together)\b/i.test(
    text || ""
  );
}

export function routeCompanion(userText, currentId = "aryan", allCompanions = BUILTIN_COMPANIONS, { autoRoute = true } = {}) {
  const low = (userText || "").toLowerCase();

  // 1. Direct name call-out across built-in and custom companions
  for (const comp of Object.values(allCompanions)) {
    const escaped = comp.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (new RegExp(`\\b${escaped}\\b`, "i").test(low)) {
      return comp.id;
    }
  }

  if (!autoRoute) return currentId;

  // 2. Skill-based auto-routing
  if (/\b(focus|pomodoro|procrastinat|motivat|habit|schedule|routine|workout)\b/i.test(low) && allCompanions.nova) {
    return "nova";
  }
  if (/\b(code|coding|program|python|javascript|react|rust|debug|bug|app|build|design|tech)\b/i.test(low) && allCompanions.kai) {
    return "kai";
  }
  if (
    /\b(research|plan|strategy|roadmap|compare|history\s+of|summarize|analyze|search|look\s*up|remember|save\s+note|save\s+memory)\b/i.test(
      low
    ) &&
    allCompanions.sage
  ) {
    return "sage";
  }

  return currentId;
}

// ---------------------------------------------------------------------------
// Backend API for Custom Companions & Avatar Uploads
// ---------------------------------------------------------------------------
export async function fetchCustomCompanions() {
  const res = await apiFetch("/api/companions");
  if (!res.ok) throw new Error("Failed to load custom companions");
  const data = await res.json();
  return data.items || [];
}

export async function saveCustomCompanion(profile) {
  const res = await apiFetch("/api/companions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(profile),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Failed to save companion");
  }
  const data = await res.json();
  return data.item;
}

export async function deleteCustomCompanion(id) {
  const res = await apiFetch(`/api/companions/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
  if (!res.ok) throw new Error("Failed to delete companion");
}

export async function uploadCompanionAvatar(id, slot, file) {
  const form = new FormData();
  form.append("file", file);
  const res = await apiFetch(`/api/companions/${encodeURIComponent(id)}/avatar?slot=${encodeURIComponent(slot)}`, {
    method: "POST",
    body: form,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Avatar upload failed");
  }
  const data = await res.json();
  return data.item;
}
