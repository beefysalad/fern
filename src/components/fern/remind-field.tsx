"use client";

import { DEFAULT_AT, leadOptions, normalizeSetting, previewTimes, type RemindType, type ReminderSetting } from "@/lib/fern/reminders";
import { Icon } from "./icon";

const toClock = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

/**
 * The "Remind me" rows used by every dialog. An item with its own time (an event, a task with a time) is reminded
 * relative to that time; an item with only a date (a bill, a task without a time) is reminded at a clock time you pick.
 */
export function RemindField({ value, onChange, ymd, minutes, type, disabled = false, idPrefix = "rm" }: {
  value: ReminderSetting;
  onChange: (next: ReminderSetting) => void;
  /** The day the item happens, when known. Used for the preview. */
  ymd: string | null;
  /** The item's own time, or null when it only has a date. */
  minutes: number | null;
  /** What the reminder is on. A habit only offers leads within its own day. */
  type?: RemindType;
  disabled?: boolean;
  idPrefix?: string;
}) {
  const dated = minutes == null;
  const setting = normalizeSetting(value, dated, type);
  const toggle = (lead: number) => onChange({ ...setting, leads: setting.leads.includes(lead) ? setting.leads.filter((l) => l !== lead) : [...setting.leads, lead] });
  const preview = ymd && setting.leads.length ? previewTimes(setting, { ymd, minutes }) : [];
  return (
    <>
      <div className={"nt-row" + (disabled ? " off" : "")}>
        <span className="nt-k" id={idPrefix + "Label"}>
          <Icon n="bell" />
          Remind me
        </span>
        <div className="nt-v lp-row" role="group" aria-labelledby={idPrefix + "Label"}>
          <button type="button" className={"lp" + (setting.leads.length === 0 ? " on" : "")} aria-pressed={setting.leads.length === 0} disabled={disabled} onClick={() => onChange({ ...setting, leads: [] })}>
            Off
          </button>
          {leadOptions(dated, type).map((o) => (
            <button type="button" key={o.minutes} className={"lp" + (setting.leads.includes(o.minutes) ? " on" : "")} aria-pressed={setting.leads.includes(o.minutes)} disabled={disabled} onClick={() => toggle(o.minutes)}>
              {o.label}
            </button>
          ))}
        </div>
      </div>
      {dated && setting.leads.length > 0 && !disabled && (
        <div className="nt-row">
          <label className="nt-k" htmlFor={idPrefix + "At"}>
            <Icon n="clock" />
            Remind at
          </label>
          <div className="nt-v">
            <input id={idPrefix + "At"} type="time" value={toClock(setting.atMinutes ?? DEFAULT_AT)} onChange={(e) => { const [h, m] = e.target.value.split(":").map(Number); if (!Number.isNaN(h)) onChange({ ...setting, atMinutes: h * 60 + m }); }} />
          </div>
        </div>
      )}
      {preview.length > 0 && !disabled && (
        <p className="rm-prev" aria-live="polite">
          You will be reminded {preview.map((p, i) => <span key={p}>{i > 0 && (i === preview.length - 1 ? " and " : ", ")}<b>{p}</b></span>)}. It shows under the bell and on Today.
        </p>
      )}
    </>
  );
}
