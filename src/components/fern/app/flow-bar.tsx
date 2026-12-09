"use client";

import Link from "next/link";
import { allPresets, clockLabel, samePreset } from "@/lib/fern/flow";
import { Icon } from "../icon";
import { useFlowTimer } from "../hooks/flow";

/** Flow on Today: a slim bar above Your day. Idle it offers the presets and Start; running it is the countdown. */
export function FlowBar() {
  const flow = useFlowTimer();
  const { summary: s, phase, remaining, total } = flow;
  if (!s) return null;
  const share = phase === "idle" ? 0 : Math.min(1, Math.max(0, 1 - remaining / total));

  if (phase === "break") {
    return (
      <div className="fl-row brk" role="group" aria-label="Flow break">
        <Icon n="timer" />
        <span className="fl-row-clock">{clockLabel(remaining)}</span>
        <span className="fl-row-what">Break · back to it when the clock runs out</span>
        <div className="fl-row-acts">
          <button type="button" className="btn btn-s btn-sm" onClick={flow.skip}>Skip</button>
        </div>
      </div>
    );
  }
  if (phase === "running" || phase === "paused") {
    return (
      <div className="fl-row live" role="group" aria-label="Flow session">
        <Icon n="timer" />
        <span className="fl-row-clock">{clockLabel(remaining)}</span>
        <span className="fl-row-what">
          {s.active?.label || "Flow session"}{phase === "paused" ? " · paused" : ""}
          <span className="fl-row-bar" aria-hidden="true"><i style={{ width: `${share * 100}%` }} /></span>
        </span>
        <div className="fl-row-acts">
          {phase === "paused"
            ? <button type="button" className="btn btn-a btn-sm" onClick={flow.resume}>Resume</button>
            : <button type="button" className="btn btn-s btn-sm" onClick={flow.pause}>Pause</button>}
          <Link href="/flow" className="btn btn-s btn-sm">Open</Link>
          <button type="button" className="btn btn-s btn-sm" onClick={flow.finish}>Finish</button>
        </div>
      </div>
    );
  }
  return (
    <div className="fl-row" role="group" aria-label="Flow timer">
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
    </div>
  );
}
