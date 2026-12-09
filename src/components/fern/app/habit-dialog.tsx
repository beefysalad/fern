"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { HABIT_COLORS, HABIT_ICONS, defaultHabit, habitInputSchema, type HabitInput } from "@/lib/fern/habit-input";
import type { HabitSummary } from "@/server/habits";
import { DAY_LETTERS } from "@/lib/fern/habit-ui";
import { Icon } from "../icon";
import { useHabits } from "../hooks/habits";
import { useModal, useOpener } from "../hooks/modal";
import { useReminderRules } from "../hooks/reminders";
import { RemindField } from "../remind-field";
import { inPopup } from "@/lib/fern/fields";
import { MoreOptions, TimeChoice } from "../fields";
import { normalizeSetting, rulesToSetting, type ReminderSetting } from "@/lib/fern/reminders";

type Schedule = HabitInput["schedule"];
const SCHEDULES: [Schedule, string][] = [["DAILY", "Every day"], ["WEEKDAYS", "Weekdays"], ["DAYS", "Pick days"], ["WEEKLY", "Times a week"]];
/** Monday first. Values are 0 = Sunday to 6 = Saturday. */
const DAY_VALUES = [1, 2, 3, 4, 5, 6, 0];
const COLOR_NAMES: Record<string, string> = { "#0f7b6c": "Green", "#2383e2": "Blue", "#7a2fc2": "Purple", "#d9730d": "Orange", "#d44c47": "Red", "#b7791f": "Gold" };
/** Units offered as pills. Litres is a convenience: amounts are stored whole, so 2 L is saved as 2000 ml. */
const UNIT_PILLS = ["ml", "L", "oz", "g", "cups", "min"] as const;
const UNIT_GOAL: Record<string, string> = { ml: "2000", L: "2", oz: "64", g: "500", cups: "8", min: "30", custom: "10" };
const UNIT_STEPS: Record<string, string[]> = { ml: ["100", "250", "500"], L: ["0.25", "0.5", "1"], oz: ["8", "12", "16"], g: ["50", "100", "250"], cups: ["1", "2"], min: ["5", "10", "15"], custom: ["1", "5", "10"] };
const toTime = (m: number | null) => (m == null ? "" : `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`);

/** Add a habit, or edit one. Mirrors the New task and Money dialogs. */
export function HabitDialog({ open, habit, onClose }: { open: boolean; habit: HabitSummary | null; onClose: () => void }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !inPopup(e) && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  // Rendered at the top of the document: the page animates with a transform, which would otherwise trap the full-screen scrim inside the page.
  return createPortal(
    <div className={"scrim" + (open ? " open" : "")} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      {open && <DialogBody key={habit?.id ?? "new"} habit={habit} onClose={onClose} />}
    </div>,
    document.body,
  );
}

function DialogBody({ habit, onClose }: { habit: HabitSummary | null; onClose: () => void }) {
  const box = useRef<HTMLFormElement>(null);
  useModal(box, true, useOpener()); // mounted only while open; its field takes focus as it mounts
  const { create, update, archive } = useHabits();
  const { saveFor, rulesFor, loaded } = useReminderRules();
  const [remind, setRemind] = useState<ReminderSetting>(() => (habit ? rulesToSetting(rulesFor("HABIT", habit.id)) : { leads: [], atMinutes: null }));
  // Only write reminders back if the person changed them, so an edit made before they load cannot erase them.
  const [remindDirty, setRemindDirty] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- show reminders that finished loading after the dialog opened
    if (loaded && habit && !remindDirty) setRemind(rulesToSetting(rulesFor("HABIT", habit.id)));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when loading finishes
  }, [loaded]);
  const [name, setName] = useState(habit?.name ?? "");
  const [schedule, setSchedule] = useState<Schedule>(habit?.schedule ?? "DAILY");
  const [days, setDays] = useState<number[]>(habit?.weekdays ?? [1, 3, 5]);
  const [weekly, setWeekly] = useState(habit?.weeklyTarget ?? 3);
  const [amount, setAmount] = useState(habit?.target != null);
  const [target, setTarget] = useState(habit?.target != null ? String(habit.target) : "");
  const [unit, setUnit] = useState<string>(() => (!habit?.unit ? "ml" : (UNIT_PILLS as readonly string[]).includes(habit.unit) ? habit.unit : "custom"));
  const [customUnit, setCustomUnit] = useState(habit?.unit && !(UNIT_PILLS as readonly string[]).includes(habit.unit) ? habit.unit : "");
  const [step, setStep] = useState(habit?.step != null ? String(habit.step) : "");
  const [time, setTime] = useState(toTime(habit?.timeMinutes ?? null));
  const [color, setColor] = useState<string>(habit?.color ?? HABIT_COLORS[2]);
  const [icon, setIcon] = useState<string>(habit?.icon ?? "flame");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const moreSummary = [remind.leads.length || remind.atMinutes != null ? "reminder on" : "no reminder", COLOR_NAMES[color]?.toLowerCase() ?? "custom color", icon].join(" · ");

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const k = unit === "L" ? 1000 : 1;
    const count = Math.round(Number(target) * k), size = Math.round(Number(step) * k);
    const storedUnit = unit === "L" ? "ml" : unit === "custom" ? customUnit.trim() : unit;
    if (!name.trim()) return setError("Give the habit a name.");
    if (amount && (!Number.isFinite(count) || count <= 0 || !target.trim())) return setError("Enter a goal, like 2000.");
    if (amount && step.trim() && (!Number.isFinite(size) || size <= 0)) return setError("Enter a quick-add size, like 250.");
    const [h, m] = time ? time.split(":").map(Number) : [0, 0];
    const input: HabitInput = {
      ...defaultHabit(name), name, schedule, color, icon: icon as HabitInput["icon"],
      days: schedule === "DAYS" ? days : [], weeklyTarget: schedule === "WEEKLY" ? weekly : null,
      target: amount ? count : null, unit: amount ? storedUnit : null, step: amount && step.trim() ? size : null,
      timeMinutes: time ? h * 60 + m : null,
    };
    const parsed = habitInputSchema.safeParse(input);
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? "Check the details and try again.");
    setError("");
    setBusy(true);
    const id = habit ? ((await update(habit.id, input)) ? habit.id : null) : await create(input);
    // Habit reminders are relative to the habit's own time, so they only exist when it has one.
    if (id && ((habit && remindDirty) || (!habit && remind.leads.length) || (habit && !time && remind.leads.length))) await saveFor("HABIT", id, time ? normalizeSetting(remind, false, "HABIT") : { leads: [], atMinutes: null }, false);
    setBusy(false);
    if (id) onClose();
  };

  return (
    <form className="dlg ntask mn-dlg" role="dialog" aria-modal="true" ref={box} aria-label={habit ? "Edit habit" : "New habit"} onSubmit={submit} noValidate>
      <div className="mn-titlebox">
        <span className="hb-ic big" style={{ background: color }} aria-hidden="true"><Icon n={icon as never} /></span>
        <input className="nt-title" autoFocus autoComplete="off" value={name} maxLength={200} onChange={(e) => { setName(e.target.value); setError(""); }} placeholder="Water, read, workout…" aria-label="Name" />
      </div>
      <div className="nt-props">
        <div className="nt-row">
          <span className="nt-k" id="hbRepeat"><Icon n="repeat" />Repeat</span>
          <div className="nt-v lp-row" role="radiogroup" aria-labelledby="hbRepeat">
            {SCHEDULES.map(([v, text]) => (
              <label key={v} className={"lp" + (schedule === v ? " on" : "")}>
                <input type="radio" name="hbRepeat" checked={schedule === v} onChange={() => setSchedule(v)} />
                {text}
              </label>
            ))}
          </div>
        </div>
        {schedule === "DAYS" && (
          <div className="nt-row">
            <span className="nt-k" id="hbDays"><Icon n="cal" />On</span>
            <div className="nt-v hb-days" role="group" aria-labelledby="hbDays">
              {DAY_VALUES.map((d, i) => (
                <button type="button" key={d} className={days.includes(d) ? "on" : ""} aria-pressed={days.includes(d)} aria-label={["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"][i]} onClick={() => setDays((cur) => (cur.includes(d) ? cur.filter((x) => x !== d) : [...cur, d]))}>
                  {DAY_LETTERS[i]}
                </button>
              ))}
            </div>
          </div>
        )}
        {schedule === "WEEKLY" && (
          <div className="nt-row">
            <span className="nt-k" id="hbWeekly"><Icon n="cal" />Per week</span>
            <div className="nt-v lp-row" role="radiogroup" aria-labelledby="hbWeekly">
              {[1, 2, 3, 4, 5, 6, 7].map((n) => (
                <label key={n} className={"lp" + (weekly === n ? " on" : "")}>
                  <input type="radio" name="hbWeekly" checked={weekly === n} onChange={() => setWeekly(n)} />
                  {n}×
                </label>
              ))}
            </div>
          </div>
        )}
        <div className="nt-row">
          <span className="nt-k" id="hbGoal"><Icon n="sliders" />Goal</span>
          <div className="nt-v lp-row" role="radiogroup" aria-labelledby="hbGoal">
            {([[false, "Check it off"], [true, "An amount"]] as const).map(([v, text]) => (
              <label key={text} className={"lp" + (amount === v ? " on" : "")}>
                <input type="radio" name="hbGoal" checked={amount === v} onChange={() => setAmount(v)} />
                {text}
              </label>
            ))}
          </div>
        </div>
        {amount && (
          <>
            <div className="nt-row">
              <label className="nt-k" htmlFor="hbTarget"><Icon n="pulse" />Daily goal</label>
              <div className="nt-v hb-amount">
                <input id="hbTarget" inputMode="decimal" placeholder={UNIT_GOAL[unit]} value={target} onChange={(e) => { setTarget(e.target.value); setError(""); }} aria-label="Daily goal" />
                {unit !== "custom" && <span>{unit}</span>}
              </div>
            </div>
            <div className="nt-row">
              <span className="nt-k" id="hbUnit"><Icon n="sliders" />Unit</span>
              <div className="nt-v lp-row" role="radiogroup" aria-labelledby="hbUnit">
                {[...UNIT_PILLS, "custom"].map((u) => (
                  <label key={u} className={"lp" + (unit === u ? " on" : "")}>
                    <input type="radio" name="hbUnit" checked={unit === u} onChange={() => { setUnit(u); if (!step || Object.values(UNIT_STEPS).some((l) => l.includes(step))) setStep(UNIT_STEPS[u][1] ?? UNIT_STEPS[u][0]); }} />
                    {u === "custom" ? "Custom" : u}
                  </label>
                ))}
                {unit === "custom" && <input className="hb-u" placeholder="pages, reps…" maxLength={24} value={customUnit} onChange={(e) => setCustomUnit(e.target.value)} aria-label="Custom unit" />}
              </div>
            </div>
            <div className="nt-row">
              <label className="nt-k" htmlFor="hbStep"><Icon n="plus" />Quick add</label>
              <div className="nt-v lp-row hb-amount">
                {UNIT_STEPS[unit].map((n) => (
                  <button type="button" key={n} className={"lp" + (step === n ? " on" : "")} aria-pressed={step === n} onClick={() => { setStep(n); setError(""); }}>{n}</button>
                ))}
                <input id="hbStep" inputMode="decimal" placeholder="Other" value={UNIT_STEPS[unit].includes(step) ? "" : step} onChange={(e) => { setStep(e.target.value); setError(""); }} aria-label="Quick-add size" />
              </div>
            </div>
          </>
        )}
        <div className="nt-row">
          <label className="nt-k" htmlFor="hbTime"><Icon n="clock" />Time</label>
          <div className="nt-v">
            <TimeChoice id="hbTime" value={time ? Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5)) : null} onChange={(m) => setTime(`${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`)} />
            {time && <button className="nt-x" type="button" aria-label="Clear time" onClick={() => setTime("")}><Icon n="x" /></button>}
            {!time && <span className="hb-hint">Anytime</span>}
          </div>
        </div>
        <MoreOptions summary={moreSummary}>
        <RemindField idPrefix="hbRemind" value={remind} onChange={(v) => { setRemind(v); setRemindDirty(true); }} ymd={null} minutes={time ? 0 : null} type="HABIT" disabled={!time || !loaded} />
        <div className="nt-row">
          <span className="nt-k" id="hbColor"><Icon n="spark" />Color</span>
          <div className="nt-v hb-swatches" role="radiogroup" aria-labelledby="hbColor">
            {HABIT_COLORS.map((c) => (
              <button type="button" key={c} role="radio" aria-checked={color === c} aria-label={COLOR_NAMES[c] ?? c} title={COLOR_NAMES[c]} className={color === c ? "on" : ""} style={{ background: c }} onClick={() => setColor(c)} />
            ))}
          </div>
        </div>
        <div className="nt-row" style={{ alignItems: "flex-start", paddingTop: 4 }}>
          <span className="nt-k" id="hbIcon" style={{ paddingTop: 7 }}><Icon n="flame" />Icon</span>
          <div className="nt-v hb-icons" role="radiogroup" aria-labelledby="hbIcon">
            {HABIT_ICONS.map((n) => (
              <button type="button" key={n} role="radio" aria-checked={icon === n} aria-label={n} className={icon === n ? "on" : ""} style={icon === n ? { background: color } : undefined} onClick={() => setIcon(n)}>
                <Icon n={n} />
              </button>
            ))}
          </div>
        </div>
        </MoreOptions>
      </div>
      <div className="dact">
        {habit && (
          <button type="button" className="btn btn-s btn-sm del" onClick={() => { if (!confirmArchive) return setConfirmArchive(true); archive(habit.id); onClose(); }} onBlur={() => setConfirmArchive(false)}>
            {confirmArchive ? "Click again to archive" : "Archive habit"}
          </button>
        )}
        <span className="mn-err" role="alert">{error}</span>
        <button type="button" className="btn btn-s btn-sm" onClick={onClose}>Cancel</button>
        <button type="submit" className="btn btn-a btn-sm" disabled={busy}>{habit ? "Save" : "Add habit"}</button>
      </div>
    </form>
  );
}
