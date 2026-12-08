"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { addDays, utcToZoned, zonedTimeToUtc } from "@/lib/fern/dates";
import { fmtDuration, nightFormError } from "@/lib/fern/sleep";
import type { SleepNightView } from "@/server/sleep";
import { Icon } from "../icon";
import { useModal, useOpener } from "../hooks/modal";
import { inPopup } from "@/lib/fern/fields";
import { DateChoice, TimeChoice } from "../fields";
import { useSleep } from "../hooks/sleep";

/** What the dialog edits: a logged night, or a wake day to log (prefilled with a guess or the usual times). */
export type NightDraft = { wakeOn: string; asleepAt: string; awakeAt: string; night: SleepNightView | null; source: "EDITED" | "MANUAL" };

const toTime = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const fromTime = (t: string) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };

/** Log a night by hand, or fix one. */
export function SleepDialog({ draft, timeZone, today, taken, onClose }: { draft: NightDraft | null; timeZone: string; today: string; taken: string[]; onClose: () => void }) {
  useEffect(() => {
    if (!draft) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !inPopup(e) && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [draft, onClose]);
  return createPortal(
    <div className={"scrim" + (draft ? " open" : "")} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      {draft && <Body key={draft.wakeOn + (draft.night?.id ?? "")} draft={draft} timeZone={timeZone} today={today} taken={taken} onClose={onClose} />}
    </div>,
    document.body,
  );
}

function Body({ draft, timeZone, today, taken, onClose }: { draft: NightDraft; timeZone: string; today: string; taken: string[]; onClose: () => void }) {
  const box = useRef<HTMLFormElement>(null);
  useModal(box, true, useOpener());
  const { log, remove } = useSleep();
  const bedLocal = utcToZoned(new Date(draft.asleepAt), timeZone), wakeLocal = utcToZoned(new Date(draft.awakeAt), timeZone);
  const [wakeOn, setWakeOn] = useState(draft.wakeOn);
  const [bed, setBed] = useState(toTime(bedLocal.minutes));
  const [wake, setWake] = useState(toTime(wakeLocal.minutes));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // A bedtime from noon on is the evening before the wake day; before noon, it is that same morning.
  const times = () => {
    if (!bed || !wake || !wakeOn) return null;
    const b = fromTime(bed), w = fromTime(wake);
    const asleepAt = zonedTimeToUtc(b >= 12 * 60 ? addDays(wakeOn, -1) : wakeOn, b, timeZone);
    const awakeAt = zonedTimeToUtc(wakeOn, w, timeZone);
    return { asleepAt, awakeAt };
  };
  const t = times();
  const minutes = t ? Math.round((t.awakeAt.getTime() - t.asleepAt.getTime()) / 60_000) : 0;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!t) return setError("Pick a date and both times.");
    const problem = nightFormError({ wakeOn, ...t, now: new Date(), taken: draft.night ? [] : taken });
    if (problem) return setError(problem);
    setBusy(true);
    const ok = await log({ wakeOn, asleepAt: t.asleepAt.toISOString(), awakeAt: t.awakeAt.toISOString(), source: draft.night ? "EDITED" : draft.source });
    setBusy(false);
    if (ok) onClose();
  };

  return (
    <form className="dlg ntask mn-dlg" role="dialog" aria-modal="true" ref={box} aria-label={draft.night ? "Edit night" : "Log a night"} onSubmit={submit} noValidate>
      <div className="mn-titlebox">
        <span className="hb-ic big sl-ic" aria-hidden="true"><Icon n="moon" /></span>
        <div className="sl-dlg-title">
          <b>{draft.night ? "Edit night" : "Log a night"}</b>
          <span>{minutes > 0 ? fmtDuration(minutes) + " asleep" : " "}</span>
        </div>
      </div>
      <div className="nt-props">
        <div className="nt-row">
          <label className="nt-k" htmlFor="slWakeOn"><Icon n="cal" />Woke up on</label>
          <div className="nt-v"><DateChoice id="slWakeOn" max={today} value={wakeOn} disabled={!!draft.night} onChange={(v) => { setWakeOn(v); setError(""); }} /></div>
        </div>
        <div className="nt-row">
          <label className="nt-k" htmlFor="slBed"><Icon n="moon" />Fell asleep</label>
          <div className="nt-v"><TimeChoice id="slBed" value={bed ? fromTime(bed) : null} onChange={(m) => { setBed(toTime(m)); setError(""); }} /></div>
        </div>
        <div className="nt-row">
          <label className="nt-k" htmlFor="slWake"><Icon n="sun" />Woke up</label>
          <div className="nt-v"><TimeChoice id="slWake" value={wake ? fromTime(wake) : null} onChange={(m) => { setWake(toTime(m)); setError(""); }} /></div>
        </div>
      </div>
      <div className="dact">
        {draft.night && (
          <button type="button" className="btn btn-s btn-sm del" onClick={() => { if (!confirmDelete) return setConfirmDelete(true); remove(draft.night!.id); onClose(); }} onBlur={() => setConfirmDelete(false)}>
            {confirmDelete ? "Click again to delete" : "Delete night"}
          </button>
        )}
        <span className="mn-err" role="alert">{error}</span>
        <button type="button" className="btn btn-s btn-sm" onClick={onClose}>Cancel</button>
        <button type="submit" className="btn btn-a btn-sm" disabled={busy}>Save</button>
      </div>
    </form>
  );
}
