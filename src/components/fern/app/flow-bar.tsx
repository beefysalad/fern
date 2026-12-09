"use client";

import { useEffect, useSyncExternalStore, type ReactNode } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import { allPresets, askDoneAbout, clockLabel, samePreset, wasAnswered } from "@/lib/fern/flow";
import { Icon } from "../icon";
import { markAnswered, readAnswered, subscribeAnswered } from "../hooks/answered";
import { useCoarseNow, useFlowTimer } from "../hooks/flow";
import { useFern } from "../store";
import { FlowAsk } from "./flow-ask";

const spring = { type: "spring", stiffness: 380, damping: 32 } as const;

/** One state of the bar. Each enters and leaves with a soft rise and fade, and the bar glides between heights. */
function Frame({ className, label, role = "group", children }: { className: string; label: string; role?: "group" | "status"; children: ReactNode }) {
  return (
    <motion.div layout className={className} role={role} aria-label={label}
      initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8, transition: { duration: 0.12 } }} transition={spring}>
      {children}
    </motion.div>
  );
}

/** Flow on Today: a slim bar above Your day. Idle it offers the presets and Start; running it is the countdown. */
export function FlowBar() {
  const flow = useFlowTimer();
  const { s: app, toggleTask } = useFern();
  const answered = useSyncExternalStore(subscribeAnswered, readAnswered, () => "");
  const now = useCoarseNow(flow.offsetMs);
  const { summary: s, phase, remaining, total } = flow;
  // Starting another session (from this prompt or anywhere) answers the one that ended, so it does not come back after a short session.
  const last = s?.last;
  const running = phase === "running" || phase === "paused";
  useEffect(() => {
    if (running && last && !wasAnswered(answered, last.id)) markAnswered(last.id);
  });
  if (!s) return null;
  const share = phase === "idle" ? 0 : Math.min(1, Math.max(0, 1 - remaining / total));

  // Ask about the task the session that just ended was on. Not before the client clock exists, so it never differs from the server render.
  const task = last?.taskId ? app.tasks.find((t) => t.id === last.taskId) ?? null : null;
  const ask = !!last && now > 0 && (phase === "break" || phase === "idle") && askDoneAbout(last, task, wasAnswered(answered, last.id), now);

  let view: ReactNode;
  if (ask && last && task) {
    view = (
      <Frame key="ask" role="group" className="fl-row ask" label="Did you finish this task?">
        <FlowAsk sessionId={last.id} title={task.title} breakRemaining={phase === "break" ? remaining : null}
          onYes={() => { if (!app.tasks.find((t) => t.id === task.id)?.done) toggleTask(task.id); }}
          onAnother={() => flow.start({ taskId: task.id })} />
      </Frame>
    );
  } else if (phase === "break") {
    view = (
      <Frame key="break" className="fl-row brk" label="Flow break">
        <Icon n="timer" />
        <span className="fl-row-clock">{clockLabel(remaining)}</span>
        <span className="fl-row-what">Break · back to it when the clock runs out</span>
        <div className="fl-row-acts">
          <button type="button" className="btn btn-s btn-sm" onClick={flow.skip}>Skip</button>
        </div>
      </Frame>
    );
  } else if (phase === "running" || phase === "paused") {
    view = (
      <Frame key="live" className="fl-row live" label="Flow session">
        <Icon n="timer" />
        <span className="fl-row-clock">{clockLabel(remaining)}</span>
        <span className="fl-row-what">
          {s.active?.label || "Flow session"}{phase === "paused" ? " · paused" : ""}
          <span className="fl-row-bar" aria-hidden="true"><i style={{ transform: `scaleX(${share})` }} /></span>
        </span>
        <div className="fl-row-acts">
          {phase === "paused"
            ? <button type="button" className="btn btn-a btn-sm" onClick={flow.resume}>Resume</button>
            : <button type="button" className="btn btn-s btn-sm" onClick={flow.pause}>Pause</button>}
          <Link href="/flow" className="btn btn-s btn-sm">Open</Link>
          <button type="button" className="btn btn-s btn-sm" onClick={flow.finish}>Finish</button>
        </div>
      </Frame>
    );
  } else {
    view = (
      <Frame key="idle" className="fl-row" label="Flow timer">
        <Icon n="timer" />
        <span className="fl-row-what">
          <b>Flow</b> · {s.prefs.focusMinutes} min focus, {s.prefs.breakMinutes} min break
        </span>
        <span className="fl-presets fl-row-presets">
          {allPresets(s.prefs.presets).map((p) => {
            const on = samePreset(p, { focus: s.prefs.focusMinutes, break: s.prefs.breakMinutes });
            return (
              <button key={`${p.focus}/${p.break}`} type="button" className={"fl-preset" + (on ? " on" : "")} aria-pressed={on}
                onClick={() => flow.settings({ focusMinutes: p.focus, breakMinutes: p.break, dailyGoal: s.prefs.dailyGoal })}>
                {p.focus}/{p.break}
              </button>
            );
          })}
        </span>
        <button type="button" className="btn btn-a btn-sm" onClick={() => flow.start({})}>Start</button>
      </Frame>
    );
  }
  return <AnimatePresence initial={false} mode="wait">{view}</AnimatePresence>;
}
