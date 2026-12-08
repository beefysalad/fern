"use client";

import Link from "next/link";
import { clockLabel } from "@/lib/fern/flow";
import { Icon } from "../icon";
import { useFlowTimer } from "../hooks/flow";

/** The sidebar count for Flow: the countdown while a session is open, otherwise today's sessions. */
export function FlowCount() {
  const { summary: s, phase, remaining } = useFlowTimer();
  if (phase === "running" || phase === "paused") return <span className="cnt fl-live">{clockLabel(remaining)}</span>;
  return <span className="cnt">{s?.todaySessions.length || ""}</span>;
}

/** The top-bar countdown, on every page, while a session or its break runs. */
export function FlowPill() {
  const { phase, remaining } = useFlowTimer();
  if (phase === "idle") return null;
  const text = phase === "break" ? `Break ${clockLabel(remaining)}` : clockLabel(remaining);
  return (
    <Link href="/flow" className={"fl-pill" + (phase === "break" ? " brk" : "") + (phase === "paused" ? " paused" : "")} aria-label={`Flow: ${text}${phase === "paused" ? ", paused" : ""}`}>
      <i aria-hidden="true" />
      {phase === "paused" ? <Icon n="timer" /> : null}
      {text}
    </Link>
  );
}
