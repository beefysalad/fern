"use client";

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
  const answer = (then?: () => void) => () => { markAnswered(sessionId); then?.(); };
  return (
    <>
      <Icon n="timer" />
      <span className="fl-row-what fl-ask-q">
        <span>{breakRemaining ? `Session done. Break ${clockLabel(breakRemaining)}` : "Session done"}</span>
        <b>Did you finish &ldquo;{title}&rdquo;?</b>
      </span>
      <motion.div className="fl-row-acts" variants={group} initial="hidden" animate="shown">
        <motion.button variants={buttons} type="button" className="btn btn-a btn-sm" onClick={answer(onYes)}>Yes, check it off</motion.button>
        <motion.button variants={buttons} type="button" className="btn btn-s btn-sm" onClick={answer(onAnother)}>Another session</motion.button>
        <motion.button variants={buttons} type="button" className="btn btn-s btn-sm" onClick={answer()}>Not yet</motion.button>
      </motion.div>
    </>
  );
}
