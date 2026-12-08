"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { addDays, toDbDate, utcToZoned, zonedTimeToUtc } from "@/lib/fern/dates";
import { chartBar, fmtDuration, targetBand } from "@/lib/fern/sleep";
import { fmt } from "@/lib/fern/utils";
import type { SleepSummary } from "@/server/sleep";
import { Icon } from "../icon";
import { useSleep } from "../hooks/sleep";
import { PageIntro } from "../intro/page-intro";
import { SleepDialog, type NightDraft } from "./sleep-dialog";

/** Axis labels and their hours after 9 PM, on the 14-hour chart. */
const AXIS: [string, number][] = [["9 PM", 0], ["Midnight", 3], ["4 AM", 7], ["11 AM", 14]];
const NEED_OPTIONS = Array.from({ length: 17 }, (_, i) => 360 + i * 15); // 6 to 10 hours, in 15-minute steps
const dayLabel = (ymd: string) => {
  const d = toDbDate(ymd);
  return { weekday: d.toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short" }), date: d.toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" }) };
};
/** Nights that began on a Friday or Saturday evening. */
const weekendNight = (wakeOn: string) => [5, 6].includes(toDbDate(addDays(wakeOn, -1)).getUTCDay());
const toTime = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const fromTime = (t: string) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };
const localTime = (iso: string, tz: string) => fmt(utcToZoned(new Date(iso), tz).minutes);

/** A draft for the dialog: the logged night, today's guess, or the plain target times. */
function draftFor(s: SleepSummary, wakeOn: string): NightDraft {
  const night = s.nights.find((n) => n.wakeOn === wakeOn) ?? null;
  if (night) return { wakeOn, asleepAt: night.asleepAt, awakeAt: night.awakeAt, night, source: "EDITED" };
  if (wakeOn === s.today && s.guess) return { wakeOn, asleepAt: s.guess.asleepAt, awakeAt: s.guess.awakeAt, night: null, source: "EDITED" };
  const tz = s.prefs.timeZone, bed = (((s.prefs.wakeMinutes - s.prefs.needMinutes) % 1440) + 1440) % 1440;
  return {
    wakeOn, night: null, source: "MANUAL",
    asleepAt: zonedTimeToUtc(bed >= 12 * 60 ? addDays(wakeOn, -1) : wakeOn, bed, tz).toISOString(),
    awakeAt: zonedTimeToUtc(wakeOn, s.prefs.wakeMinutes, tz).toISOString(),
  };
}

export function SleepView() {
  const { summary: s, bed, settings } = useSleep();
  const [draft, setDraft] = useState<NightDraft | null>(null);
  const close = useCallback(() => setDraft(null), []);

  // /sleep?bed=1 (from the wind-down notification): note bedtime once, then drop the query.
  const tapped = useRef(false);
  useEffect(() => {
    if (tapped.current || new URLSearchParams(window.location.search).get("bed") !== "1") return;
    tapped.current = true;
    bed();
    window.history.replaceState(null, "", "/sleep");
  }, [bed]);

  const tz = s?.prefs.timeZone ?? "UTC";
  const days = s ? Array.from({ length: 14 }, (_, i) => addDays(s.today, i - 13)) : [];
  const band = s ? targetBand(s.target.bedMinutes, s.prefs.wakeMinutes) : { top: 0, height: 0 };
  const owedShare = s ? Math.min(1, s.debt / (s.prefs.needMinutes * 2)) : 0;

  return (
    <div className="page mn sl">
      <PageIntro page="sleep" />
      <div className="mn-top">
        <div>
          <h1>Sleep</h1>
          <div className="date">{s ? `${s.nights.length} of the last 14 nights logged` : " "}</div>
        </div>
        <button className="btn btn-a btn-sm" type="button" onClick={() => s && setDraft(draftFor(s, s.today))} disabled={!s} data-tour="sleep-log">
          <Icon n="plus" />
          Log a night
        </button>
      </div>

      {s && (
        <>
          <div className="stats mn-stats sl-stats">
            <div className="stat mn-stat" data-tour="sleep-debt">
              <span className="lb">You owe</span>
              <div className="big">{s.debt ? fmtDuration(s.debt) : "Nothing"}</div>
              <div className="sl-meter" aria-hidden="true"><i style={{ width: `${owedShare * 100}%` }} /></div>
              <small>Over the last 14 nights, against the {fmtDuration(s.prefs.needMinutes)} you need.</small>
            </div>
            <div className="stat mn-stat sl-tonight">
              <span className="lb">Tonight</span>
              <div className="big">Bed by {fmt(s.target.bedMinutes)}</div>
              <small>{s.target.payback ? `${s.target.payback} minutes early, to pay some back.` : `To wake at ${fmt(s.prefs.wakeMinutes)} rested.`}</small>
              <button className="btn btn-s btn-sm" type="button" onClick={bed} disabled={s.bedTappedTonight}>
                <Icon n="moon" />
                {s.bedTappedTonight ? "Noted. Sleep well" : "Going to bed"}
              </button>
            </div>
            <div className="stat mn-stat">
              <span className="lb">Consistency</span>
              <div className="big">{s.streak}<small> {s.streak === 1 ? "night" : "nights"} on time</small></div>
              <small>
                {s.spread == null ? "Log two nights to see how steady your bedtime is." : `Bedtime varies by about ±${s.spread}m.`}
                {s.drift != null && s.drift > 0 && ` Weekends start ${fmtDuration(s.drift)} later.`}
              </small>
            </div>
          </div>

          <div className="mn-card" data-tour="sleep-chart">
            <div className="mn-head">
              <h3>Last 14 nights</h3>
              <p>Tap a night to fix it, or an empty one to log it. Friday and Saturday nights are in amber; the dashed lines are tonight&apos;s target.</p>
            </div>
            <div className="sl-chart">
              <div className="sl-axis" aria-hidden="true">
                {AXIS.map(([label, at]) => <span key={label} style={{ top: `${(at / 14) * 100}%` }}>{label}</span>)}
              </div>
              <div className="sl-plot">
                <div className="sl-band" aria-hidden="true">
                  <i style={{ top: `${band.top * 100}%`, height: `${band.height * 100}%` }} />
                </div>
                {days.map((d) => {
                  const n = s.nights.find((x) => x.wakeOn === d);
                  const bar = n ? chartBar({ wakeOn: n.wakeOn, asleepAt: new Date(n.asleepAt), awakeAt: new Date(n.awakeAt) }, tz) : null;
                  const { weekday, date } = dayLabel(d);
                  const label = n ? `${weekday} ${date}: asleep ${localTime(n.asleepAt, tz)} to ${localTime(n.awakeAt, tz)}, ${fmtDuration(n.minutes)}` : `${weekday} ${date}: not logged`;
                  return (
                    <button key={d} type="button" className={"sl-col" + (d === s.today ? " today" : "")} aria-label={label} title={label} onClick={() => setDraft(draftFor(s, d))}>
                      <span className="sl-track">
                        {bar ? (
                          <i className={"sl-bar" + (weekendNight(d) ? " wk" : "")} style={{ top: `${bar.top * 100}%`, height: `${bar.height * 100}%` }} />
                        ) : (
                          <i className="sl-bar none" />
                        )}
                      </span>
                      <span className="sl-day"><b>{weekday}</b>{date}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="mn-card sl-settings">
            <div className="mn-head"><h3>Your sleep</h3></div>
            <div className="sl-set-row">
              <label>
                <span>I need</span>
                <select value={s.prefs.needMinutes} onChange={(e) => settings({ needMinutes: Number(e.target.value), wakeMinutes: s.prefs.wakeMinutes, reminder: s.prefs.reminder })}>
                  {!NEED_OPTIONS.includes(s.prefs.needMinutes) && <option value={s.prefs.needMinutes}>{fmtDuration(s.prefs.needMinutes)}</option>}
                  {NEED_OPTIONS.map((m) => <option key={m} value={m}>{fmtDuration(m)}</option>)}
                </select>
              </label>
              <label>
                <span>I wake at</span>
                <input type="time" defaultValue={toTime(s.prefs.wakeMinutes)} key={s.prefs.wakeMinutes} onBlur={(e) => e.target.value && fromTime(e.target.value) !== s.prefs.wakeMinutes && settings({ needMinutes: s.prefs.needMinutes, wakeMinutes: fromTime(e.target.value), reminder: s.prefs.reminder })} />
              </label>
              <label className="sl-sw">
                <span>Wind-down nudge</span>
                <button type="button" className={"rm-sw" + (s.prefs.reminder ? " on" : "")} role="switch" aria-checked={s.prefs.reminder} aria-label="Wind-down nudge" onClick={() => settings({ needMinutes: s.prefs.needMinutes, wakeMinutes: s.prefs.wakeMinutes, reminder: !s.prefs.reminder })}><i /></button>
              </label>
            </div>
            <p className="sl-note">The nudge comes 30 minutes before bedtime, while Fern is open.</p>
          </div>
        </>
      )}

      <SleepDialog draft={draft} timeZone={tz} today={s?.today ?? ""} taken={s?.nights.map((n) => n.wakeOn) ?? []} onClose={close} />
    </div>
  );
}
