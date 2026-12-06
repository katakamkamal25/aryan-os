import { useEffect, useState } from "react";
import neutral from "../assets/aryan_neutral.png";
import talkOpen from "../assets/aryan_talk_open.png";
import smile from "../assets/aryan_smile.png";
import smileOpen from "../assets/aryan_smile_open.png";
import laugh from "../assets/aryan_laugh.png";
import surprised from "../assets/aryan_surprised.png";
import thinking from "../assets/aryan_thinking.png";
import angry from "../assets/aryan_angry.png";
import tired from "../assets/aryan_tired.png";
import determined from "../assets/aryan_determined.png";

const SPRITES = { neutral, smile, laugh, surprised, thinking, angry, tired, determined };
const OPEN_VARIANTS = { neutral: talkOpen, smile: smileOpen, surprised: talkOpen, thinking: talkOpen, angry: talkOpen, tired: talkOpen, determined: talkOpen };

export default function AryanAvatar({ status, expression }) {
  const [mouthOpen, setMouthOpen] = useState(false);

  useEffect(() => {
    if (status !== "speaking") {
      setMouthOpen(false);
      return;
    }
    const id = setInterval(() => setMouthOpen((o) => !o), 130);
    return () => clearInterval(id);
  }, [status]);

  const closed = SPRITES[expression] || neutral;
  const openSrc = OPEN_VARIANTS[expression] || talkOpen;
  const speaking = status === "speaking";

  return (
    <div className="avatar-wrap" data-testid="aryan-avatar">
      <div className="avatar-breathe">
        <div
          className={`avatar-sway sprite-box ${expression === "laugh" && speaking ? "laugh-bounce" : ""} ${
            speaking && expression !== "laugh" ? "talk-nod" : ""
          }`}
        >
          <img key={expression} src={closed} className="avatar-img" alt="Aryan, your local AI avatar" draggable={false} />
          <img
            src={openSrc}
            className={`avatar-img avatar-mouth ${speaking && mouthOpen ? "is-on" : ""}`}
            alt=""
            aria-hidden
            draggable={false}
          />
        </div>
      </div>
    </div>
  );
}
