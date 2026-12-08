"use client";

import { useState } from "react";
import Link from "next/link";
import { toDbDate, utcToZoned } from "@/lib/fern/dates";
import { fmtDuration, SLEEP, todayRow } from "@/lib/fern/sleep";
import { fmt } from "@/lib/fern/utils";
import { Icon } from "../icon";
import { useAccountDay } from "../hooks/account";
import { useSleep } from "../hooks/sleep";

const STEP = 15 * 60_000;
const dismissKey = (userId: string) => `fern.sleep.dismissed.${userId}`;
const readDismissed = (userId: string) => { try { return localStorage.getItem(dismissKey(userId)); } catch { return null; } };
const shortDate = (ymd: string) => toDbDate(ymd).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" });

/** "Dec 7, 11:20 PM", in the person's zone. */
function stamp(at: Date, tz: string) {
  const z = utcToZoned(at, tz);
  return `${shortDate(z.ymd)}, ${fmt(z.minutes)}`;
}

/** Today's sleep row: the morning check, last night's result, or tonight's bedtime. */
export function SleepToday() {
  const { userId, now } = useAccountDay();
  const { summary: s } = useSleep();
  const [, rerender] = useState(0); // the dismissal lives in localStorage; this just redraws after it changes
  if (!s || !now) return null;
  const row = todayRow(s, now.minutes, readDismissed(userId) === s.today);
  if (!row) return null;
  const dismiss = () => { try { localStorage.setItem(dismissKey(userId), s.today); } catch {} rerender((n) => n + 1); };
  if (row === "morning" && s.guess) return <MorningCheck key={s.guess.asleepAt + s.guess.awakeAt} guess={s.guess} wakeOn={s.today} tz={s.prefs.timeZone} onDismiss={dismiss} />;
  if (row === "logged" && s.lastNight)
    return (
      <div className="sl-row done">
        <Icon n="check" />
        <span>Slept <b>{fmtDuration(s.lastNight.minutes)}</b> · {s.debt ? <>you owe <b>{fmtDuration(s.debt)}</b></> : "you're all caught up"} · tonight, bed by <b>{fmt(s.target.bedMinutes)}</b></span>
        <Link className="link" href="/sleep">Sleep</Link>
      </div>
    );
  return <EveningRow />;
}

function EveningRow() {
  const { summary: s, bed } = useSleep();
  if (!s) return null;
  return (
    <div className="sl-row">
      <Icon n="moon" />
      <span>Bed by <b>{fmt(s.target.bedMinutes)}</b>{s.target.payback ? ` · ${s.target.payback} min early to pay some back` : ""}</span>
      <button className="btn btn-a btn-sm" type="button" onClick={bed}>Going to bed</button>
    </div>
  );
}

function MorningCheck({ guess, wakeOn, tz, onDismiss }: { guess: { asleepAt: string; awakeAt: string }; wakeOn: string; tz: string; onDismiss: () => void }) {
  const { log } = useSleep();
  const [asleep, setAsleep] = useState(() => new Date(guess.asleepAt).getTime());
  const [awake, setAwake] = useState(() => new Date(guess.awakeAt).getTime());
  const [busy, setBusy] = useState(false);
  const moved = asleep !== new Date(guess.asleepAt).getTime() || awake !== new Date(guess.awakeAt).getTime();
  const minutes = Math.round((awake - asleep) / 60_000);
  // Keep the night sensible while nudging: at least 15 minutes, at most 16 hours, and the wake time on this day and not ahead of now.
  const ok = (a: number, w: number) => w - a >= STEP && w - a <= SLEEP.maxNight * 60_000 && w <= Date.now() && utcToZoned(new Date(w), tz).ymd === wakeOn;
  const nudge = (which: "bed" | "wake", by: number) => {
    const a = which === "bed" ? asleep + by : asleep, w = which === "wake" ? awake + by : awake;
    if (!ok(a, w)) return;
    setAsleep(a); setAwake(w);
  };
  const save = async () => {
    setBusy(true);
    await log({ wakeOn, asleepAt: new Date(asleep).toISOString(), awakeAt: new Date(awake).toISOString(), source: moved ? "EDITED" : "GUESS_CONFIRMED" });
    setBusy(false);
  };
  return (
    <div className="sl-row sl-morning" role="group" aria-label="Last night's sleep">
      <Icon n="moon" />
      <div className="sl-m-body">
        <b>Good morning. Slept about this long?</b>
        <div className="sl-m-times">
          <span className="sl-adj">
            <button type="button" aria-label="Fell asleep 15 minutes earlier" onClick={() => nudge("bed", -STEP)}>−</button>
            {stamp(new Date(asleep), tz)}
            <button type="button" aria-label="Fell asleep 15 minutes later" onClick={() => nudge("bed", STEP)}>+</button>
          </span>
          <span aria-hidden="true">→</span>
          <span className="sl-adj">
            <button type="button" aria-label="Woke up 15 minutes earlier" onClick={() => nudge("wake", -STEP)}>−</button>
            {stamp(new Date(awake), tz)}
            <button type="button" aria-label="Woke up 15 minutes later" onClick={() => nudge("wake", STEP)}>+</button>
          </span>
          <b className="sl-m-len">{fmtDuration(minutes)}</b>
        </div>
      </div>
      <button className="btn btn-a btn-sm" type="button" onClick={save} disabled={busy}>Looks right</button>
      <button className="nt-x" type="button" aria-label="Not today" title="Not today" onClick={onDismiss}><Icon n="x" /></button>
    </div>
  );
}
