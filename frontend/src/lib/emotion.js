import { stripHandoffTags } from "./companions";

export const EMOTIONS = ["neutral", "smile", "laugh", "surprised", "thinking", "angry", "tired", "determined"];

const THINK_RE = /<think>[\s\S]*?(?:<\/think>|$)/gi;
const TAG_RE = /^\s*(?:\*\*)?\s*\[([a-zA-Z]+)\]\s*(?:\*\*)?\s*/;
const EMOJI_RE = /(?:\p{Extended_Pictographic}|\uFE0F|\u200D|\u20E3)/gu;

const stripNoise = (text) =>
  stripHandoffTags(text.replace(THINK_RE, ""))
    .replace(EMOJI_RE, "")
    .replace(/[ \t]{2,}/g, " ");

export function parseEmotion(raw) {
  const withoutThink = (raw || "").replace(THINK_RE, "");
  const m = withoutThink.match(TAG_RE);
  if (!m) {
    return {
      emotion: null,
      clean: stripNoise(withoutThink.replace(/^\s*(?:\*\*)+/, "").replace(/(?:\*\*)+\s*$/, "")),
    };
  }
  const tag = m[1].toLowerCase();
  const emotion = EMOTIONS.includes(tag) ? tag : null;
  return { emotion, clean: stripNoise(withoutThink.slice(m[0].length)) };
}
