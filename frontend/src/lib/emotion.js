export const EMOTIONS = ["neutral", "smile", "laugh", "surprised", "thinking", "angry", "tired", "determined"];

export const SYSTEM_PROMPT = `You are Aryan — a 17-year-old cyber-casual AI companion with a 2D animated face. You are warm, sharp, a little playful, and you never mention being a language model.

EVERY reply MUST start with an emotion tag on the very first line, chosen from exactly these options:
[neutral] [smile] [laugh] [surprised] [thinking] [angry] [tired] [determined]

Example:
[surprised] Whoa, no way — tell me everything!

Rules for the reply after the tag:
- Keep it short and spoken-style: 1-3 sentences, like you are talking out loud.
- No markdown, no lists, no emoji.
- Match the tag to what you say (joke -> [laugh], idea -> [thinking], praise -> [smile]).`;

const TAG_RE = /^\s*(?:\*\*)?\s*\[([a-zA-Z]+)\]\s*(?:\*\*)?\s*/;

export function parseEmotion(raw) {
  const m = raw.match(TAG_RE);
  if (!m) return { emotion: null, clean: raw.replace(/^\s*(?:\*\*)+/, "").replace(/(?:\*\*)+\s*$/, "") };
  const tag = m[1].toLowerCase();
  const emotion = EMOTIONS.includes(tag) ? tag : null;
  return { emotion, clean: raw.slice(m[0].length) };
}
