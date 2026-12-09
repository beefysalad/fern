"use client";

import { useEffect, useState } from "react";
import { motion, type Variants } from "framer-motion";
import { clockLabel } from "@/lib/fern/flow";
import { markAnswered } from "../hooks/answered";
import { Icon } from "../icon";

const buttons: Variants = {
  hidden: { opacity: 0, y: 6 },
  shown: { opacity: 1, y: 0 },
};
const group: Variants = {
  hidden: {},
  shown: { transition: { staggerChildren: 0.04, delayChildren: 0.08 } },
};

/** "Did you finish it?": what the Flow bar becomes when a session on a task has just ended. */
export function FlowAsk({ sessionId, title, breakRemaining, onYes, onAnother }: {
  sessionId: string;
  title: string;
  /** Milliseconds of break left, or null when there is none. */
  breakRemaining: number | null;
  onYes: () => void;
  onAnother: () => void;
}) {
  // Yes and Another session are not recorded as answered: when they work, the task is done or a new session runs and the prompt goes by itself; when they fail it stays so you can try again.
  const [said, setSaid] = useState("");
  const [sent, setSent] = useState(false);
  // The announcement is filled in after mount, as a screen reader ignores a live region that arrives already full.
  useEffect(() => { const id = requestAnimationFrame(() => setSaid(`Session done. Did you finish ${title}?`)); return () => cancelAnimationFrame(id); }, [title]);
  useEffect(() => { if (!sent) return; const t = setTimeout(() => setSent(false), 2000); return () => clearTimeout(t); }, [sent]);
  const once = (then: () => void) => () => { if (sent) return; setSent(true); then(); };
  return (
    <>
      <span className="sr-only" role="status">{said}</span>
      <Icon n="timer" />
      <span className="fl-row-what fl-ask-q">
        <span>{breakRemaining ? `Session done. Break ${clockLabel(breakRemaining)}` : "Session done"}</span>
        <b>Did you finish &ldquo;{title}&rdquo;?</b>
      </span>
      <motion.div className="fl-row-acts" variants={group} initial="hidden" animate="shown">
        <motion.button variants={buttons} type="button" className="btn btn-a btn-sm" disabled={sent} onClick={once(onYes)}>Yes, check it off</motion.button>
        <motion.button variants={buttons} type="button" className="btn btn-s btn-sm" disabled={sent} onClick={once(onAnother)}>Another session</motion.button>
        <motion.button variants={buttons} type="button" className="btn btn-s btn-sm" onClick={() => markAnswered(sessionId)}>Not yet</motion.button>
      </motion.div>
    </>
  );
}
