"use client";

import { useState, type FormEvent } from "react";
import { FLOW_PRESET_LIMITS, FLOW_PRESETS, isFlowPreset, samePreset, type FlowPreset } from "@/lib/fern/flow";

const { focusMin, focusMax, breakMin, breakMax } = FLOW_PRESET_LIMITS;
const RANGE_MESSAGE = `Focus is ${focusMin} to ${focusMax} minutes and break is ${breakMin} to ${breakMax}, in whole numbers.`;

/** A length typed into a field: whole minutes, or null while it is empty or not a number. */
function minutes(text: string): number | null {
  return /^\d+$/.test(text.trim()) ? Number(text.trim()) : null;
}

type Action = { label: string; onClick: (p: FlowPreset) => void; primary?: boolean; save?: boolean };

/**
 * Two number fields (focus and break, in minutes) and the buttons that act on them. Nothing invalid is passed on.
 * A button marked `save` also refuses a length that is already a built-in or saved preset.
 */
export function PresetForm({ initial, saved, actions, idPrefix }: { initial: FlowPreset; saved: readonly FlowPreset[]; actions: Action[]; idPrefix: string }) {
  const [focus, setFocus] = useState(String(initial.focus));
  const [rest, setRest] = useState(String(initial.break));
  const [error, setError] = useState<string | null>(null);

  const run = (a: Action) => {
    const f = minutes(focus), b = minutes(rest);
    const p = f === null || b === null ? null : { focus: f, break: b };
    if (!p || !isFlowPreset(p)) return setError(RANGE_MESSAGE);
    if (a.save && (FLOW_PRESETS.some((x) => samePreset(x, p)) || saved.some((x) => samePreset(x, p)))) return setError("You already have that length.");
    setError(null);
    a.onClick(p);
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    run(actions.find((a) => a.primary) ?? actions[0]);
  };
  const edit = (set: (v: string) => void) => (e: { target: { value: string } }) => { set(e.target.value); setError(null); };

  return (
    <form className="fl-pform" onSubmit={submit} noValidate>
      <label className="fl-pfield" htmlFor={`${idPrefix}-focus`}>
        <span>Focus</span>
        <input id={`${idPrefix}-focus`} className="fl-pinput" inputMode="numeric" autoComplete="off" maxLength={3} value={focus} aria-invalid={!!error} onChange={edit(setFocus)} />
        <span className="fl-punit">min</span>
      </label>
      <label className="fl-pfield" htmlFor={`${idPrefix}-break`}>
        <span>Break</span>
        <input id={`${idPrefix}-break`} className="fl-pinput" inputMode="numeric" autoComplete="off" maxLength={2} value={rest} aria-invalid={!!error} onChange={edit(setRest)} />
        <span className="fl-punit">min</span>
      </label>
      <span className="fl-pactions">
        {actions.map((a) => (
          <button key={a.label} type="button" className={"btn btn-sm " + (a.primary ? "btn-a" : "btn-s")} onClick={() => run(a)}>{a.label}</button>
        ))}
      </span>
      {error && <p className="fl-perr" role="alert">{error}</p>}
    </form>
  );
}
