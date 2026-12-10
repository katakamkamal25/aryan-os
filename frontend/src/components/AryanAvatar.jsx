import { useEffect, useState } from "react";
import { apiUrl } from "@/lib/api";

const spriteContext = require.context("../assets", true, /aryan_[a-z_]+\.png$/);

function loadSet(prefix) {
  const get = (name) => {
    const key = prefix ? `./${prefix}/${name}.png` : `./${name}.png`;
    try {
      return spriteContext(key);
    } catch {
      return spriteContext(`./${name}.png`);
    }
  };
  const neutral = get("aryan_neutral");
  const talkOpen = get("aryan_talk_open");
  const smile = get("aryan_smile");
  const smileOpen = get("aryan_smile_open");
  const laugh = get("aryan_laugh");
  const surprised = get("aryan_surprised");
  const thinking = get("aryan_thinking");
  const angry = get("aryan_angry");
  const tired = get("aryan_tired");
  const determined = get("aryan_determined");

  return {
    sprites: { neutral, smile, laugh, surprised, thinking, angry, tired, determined },
    openVariants: {
      neutral: talkOpen,
      smile: smileOpen,
      laugh: smileOpen,
      surprised: talkOpen,
      thinking: talkOpen,
      angry: talkOpen,
      tired: talkOpen,
      determined: talkOpen,
    },
  };
}

const SPRITE_PACKS = {
  aryan: loadSet(""),
  bhushan: loadSet("bhushan"),
  kareem: loadSet("kareem"),
  antony: loadSet("antony"),
};

export default function AryanAvatar({ status, expression, companion, mouthLevel = null }) {
  const [fallbackOpen, setFallbackOpen] = useState(false);
  const speaking = status === "speaking";
  const hasLiveAudio = speaking && typeof mouthLevel === "number";

  useEffect(() => {
    if (!speaking || hasLiveAudio) {
      setFallbackOpen(false);
      return;
    }
    const id = setInterval(() => setFallbackOpen((o) => !o), 130);
    return () => clearInterval(id);
  }, [speaking, hasLiveAudio]);

  const customIdle = companion?.avatarIdle ? apiUrl(companion.avatarIdle) : "";
  const customTalk = companion?.avatarTalk ? apiUrl(companion.avatarTalk) : customIdle;

  const packKey = companion?.spritePack || "aryan";
  const set = SPRITE_PACKS[packKey] || SPRITE_PACKS.aryan;
  const closed = customIdle || set.sprites[expression] || set.sprites.neutral;
  const openSrc = customIdle ? customTalk : set.openVariants[expression] || set.openVariants.neutral;

  const mouthOpacity = !speaking
    ? 0
    : hasLiveAudio
      ? mouthLevel > 0.06
        ? Math.min(1, mouthLevel * 1.35)
        : 0
      : fallbackOpen
        ? 1
        : 0;

  return (
    <div className="avatar-wrap" data-testid="aryan-avatar">
      <div className="avatar-breathe">
        <div
          className={`avatar-sway sprite-box ${expression === "laugh" && speaking ? "laugh-bounce" : ""} ${
            speaking && expression !== "laugh" ? "talk-nod" : ""
          }`}
        >
          <img
            key={`${companion?.id || "aryan"}-${expression}-${customIdle}`}
            src={closed}
            className="avatar-img"
            alt={`${companion?.name || "Companion"} avatar`}
            draggable={false}
          />
          {openSrc && openSrc !== closed ? (
            <img
              src={openSrc}
              className="avatar-img avatar-mouth"
              style={{ opacity: mouthOpacity }}
              alt=""
              aria-hidden
              draggable={false}
            />
          ) : null}
        </div>
      </div>
    </div>
  );
}
