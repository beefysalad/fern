"use client";

import { useState, type CSSProperties } from "react";
import type { HabitSummary } from "@/server/habits";
import { addDays, toDbDate } from "@/lib/fern/dates";
import { DAY_LETTERS, formatAmount, scheduleLabel, streakLabel, tonightNudge, weekCells, weekdayPattern, weekSoFar } from "@/lib/fern/habit-ui";
import { Icon } from "../icon";
import { useHabits } from "../hooks/habits";
import { HabitDialog } from "./habit-dialog";
import { PageHeader } from "./shared";
import { PageIntro } from "../intro/page-intro";
import { isStarterHabit } from "@/lib/fern/starter";

const stagger = (i: number) => ({ "--i": Math.min(i, 12) }) as CSSProperties;
const dayLabel = (ymd: string) => toDbDate(ymd).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" });
const STATE_TEXT = { done: "done", part: "partly done", skip: "skipped", rest: "rest day", miss: "missed", open: "not done", future: "upcoming" } as const;

function Stat({ label, big, small, note }: { label: string; big: string; small?: string; note: string }) {
  return (
    <div className="stat mn-stat">
      <span className="lb">{label}</span>
      <div className="big">{big}{small && <small> {small}</small>}</div>
      <small>{note}</small>
    </div>
  );
}

function HabitRow({ h, today, i, onEdit }: { h: HabitSummary; today: string; i: number; onEdit: (h: HabitSummary) => void }) {
  const { toggle, add, skip } = useHabits();
  const [open, setOpen] = useState(false);
  const week = weekCells(h.cells, today);
  const weekly = h.schedule === "WEEKLY";
  const amountTotal = h.amountToday ?? 0;
  const hasAmount = h.target != null;
  const left = weekly ? (h.weeklyTarget ?? 1) - h.weekDone : 0;
  // An amount habit gets its own line under the row, so the progress bar has room to breathe.
  const wideAmount = hasAmount && !h.skippedToday && !weekly && (h.dueToday || h.doneToday);

  return (
    <div className="hb-card" style={{ ...stagger(i), "--c": h.color } as CSSProperties} data-tour={i === 0 ? "habit-card" : undefined}>
      <div className="hb-row" data-tour={isStarterHabit(h.name) ? "habit-example" : undefined}>
        <span className="hb-ic" aria-hidden="true"><Icon n={h.icon as never} /></span>
        <div className="hb-nm">
          <button className="hb-name" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
            {h.name}
            <Icon n="chevr" />
          </button>
          <small>{scheduleLabel(h)}</small>
        </div>
        <span className="hb-chip" title={`Best: ${h.best} ${h.streakUnit}`}>
          <Icon n="flame" />
          {streakLabel(h)}
        </span>
        <div className="hb-tools">
        <div className="hb-wk" role="list" aria-label="This week">
          {week.map((d, k) => (
            <div key={d.ymd} role="listitem" aria-label={`${dayLabel(d.ymd)}: ${STATE_TEXT[d.cell]}`}>
              <span>{DAY_LETTERS[k]}</span>
              <i className={"hb-d " + d.cell + (d.isToday ? " today" : "")} />
            </div>
          ))}
        </div>
        <div className={"hb-act" + (wideAmount ? " amt" : "")}>
          {h.skippedToday ? (
            <>
              <span className="hb-note">Skipped today</span>
              <button className="hb-link" onClick={() => skip(h.id, today)}>Undo</button>
            </>
          ) : weekly ? (
            <>
              <button className={"btn btn-sm " + (h.doneToday ? "hb-ok" : "btn-a")} onClick={() => toggle(h.id, today)}>
                {h.doneToday && <Icon n="check" />}
                {h.doneToday ? "Done today" : "Mark done"}
              </button>
              <span className="hb-note">{left > 0 ? `${h.weekDone} of ${h.weeklyTarget} this week` : "Week goal met"}</span>
            </>
          ) : !h.dueToday && !h.doneToday ? (
            <span className="hb-note">Rest day</span>
          ) : hasAmount ? (
            <>
              <b className="hb-amt">{formatAmount(amountTotal, h.unit)} <span>/ {formatAmount(h.target!, h.unit)}</span></b>
              <div className="hb-bar"><i style={{ width: `${Math.min(100, (amountTotal / h.target!) * 100)}%` }} /></div>
              {h.doneToday ? (
                <button className="btn btn-sm hb-ok" onClick={() => toggle(h.id, today)}><Icon n="check" />Done</button>
              ) : (
                <button className="btn btn-sm btn-s" onClick={() => add(h.id, today, h.step ?? 1)} aria-label={`Add ${formatAmount(h.step ?? 1, h.unit)} to ${h.name}`}>+{formatAmount(h.step ?? 1, h.unit)}</button>
              )}
            </>
          ) : (
            <>
              <button className={"btn btn-sm " + (h.doneToday ? "hb-ok" : "btn-a")} onClick={() => toggle(h.id, today)}>
                {h.doneToday && <Icon n="check" />}
                {h.doneToday ? "Done today" : "Mark done"}
              </button>
              {!h.doneToday && <button className="hb-link" onClick={() => skip(h.id, today)}>Skip today</button>}
            </>
          )}
        </div>
        </div>
        <button className="hb-edit" onClick={() => onEdit(h)} aria-label={`Edit ${h.name}`}><Icon n="sliders" /></button>
      </div>
      {open && (
        <div className="hb-hist">
          <p>Last 12 weeks. Click any day to change it. Best streak: {h.best} {h.streakUnit}.</p>
          <div className="hmap">
            {h.cells.map((cell, k) => {
              const ymd = addDays(today, k - (h.cells.length - 1));
              return (
                <button key={ymd} className={"hm-" + cell + (k === h.cells.length - 1 ? " today" : "")} style={cell === "done" ? { background: h.color } : undefined} aria-label={`${dayLabel(ymd)}: ${STATE_TEXT[cell]}`} title={dayLabel(ymd)} onClick={() => toggle(h.id, ymd)} />
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

export function HabitsView() {
  const { habits, due, doneCount, today, toggle, add } = useHabits();
  const [dialog, setDialog] = useState<{ habit: HabitSummary | null } | null>(null);
  const week = today ? weekSoFar(habits, today) : { hit: 0, of: 0, skipped: 0, percent: null };
  const longest = habits.filter((h) => h.streakUnit === "days").sort((a, b) => b.streak - a.streak)[0];
  const nudge = today ? tonightNudge(habits) : null;
  const nudged = nudge ? habits.find((h) => h.id === nudge.id) : undefined;
  const pattern = today ? weekdayPattern(habits, today) : null;
  const remaining = due.filter((h) => !h.doneToday).map((h) => h.name);
  const open = (habit: HabitSummary | null) => setDialog({ habit });

  return (
    <div className="page mn">
      <PageIntro page="habits" />
      <PageHeader title="Habits" sub={today ? toDbDate(today).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "long", month: "long", day: "numeric" }) : " "} action={{ label: "New habit", onClick: () => open(null), disabled: !today, tour: "habits-add" }} />

      <div className="stats mn-stats">
        <Stat label="Done today" big={String(doneCount)} small={`of ${due.length} due`} note={remaining.length ? (remaining.length > 3 ? `${remaining.slice(0, 3).join(", ")} and ${remaining.length - 3} more to go` : `${remaining.join(", ")} to go`) : due.length ? "All done. Nice." : "Nothing due today"} />
        <Stat label="This week so far" big={week.percent == null ? "–" : `${week.percent}%`} note={week.of ? `${week.hit} of ${week.of} check-ins${week.skipped ? `, ${week.skipped} skipped` : ""}` : "No check-ins yet"} />
        <Stat label="Longest streak" big={String(longest?.streak ?? 0)} small="days" note={longest && longest.streak > 0 ? longest.name : "Start one today"} />
      </div>

      {habits.length === 0 ? (
        <div className="mn-card">
          <div className="mn-empty">
            <Icon n="flame" />
            <b>No habits yet.</b>
            <span>Add one and tick it off each day. You can set a schedule and a daily amount.</span>
            <button className="btn btn-s btn-sm" type="button" onClick={() => open(null)} disabled={!today}><Icon n="plus" />Add your first habit</button>
          </div>
        </div>
      ) : (
        <div className="two hb-two">
          <div className="col">{today && habits.map((h, i) => <HabitRow key={h.id} h={h} today={today} i={i} onEdit={(x) => open(x)} />)}</div>
          <div className="col">
            {nudge && nudged && today && (
              <div className="mn-card hb-tonight" style={{ "--c": nudged.color } as CSSProperties}>
                <div className="mn-head">
                  <h3>Tonight</h3>
                  <p>{nudge.text}</p>
                </div>
                <div style={{ padding: "0 20px 16px" }}>
                  {nudged.target != null ? (
                    <button className="btn btn-s btn-sm" onClick={() => add(nudged.id, today, nudged.step ?? 1)}>+{formatAmount(nudged.step ?? 1, nudged.unit)}</button>
                  ) : (
                    <button className="btn btn-a btn-sm" onClick={() => toggle(nudged.id, today)}>Mark done</button>
                  )}
                </div>
              </div>
            )}
            {pattern && (
              <div className="mn-card" data-tour="habits-week">
                <div className="mn-head">
                  <h3>Your week</h3>
                  <p>Share of habits done, last 8 weeks.</p>
                </div>
                <div className="hb-bars">
                  {pattern.bars.map((b, i) => {
                    const weak = pattern.weakest?.name === b.name;
                    return (
                      <div className="hb-bc" key={b.name}>
                        <span className={"hb-pc" + (weak ? " weak" : "")}>{b.rate == null ? "" : `${Math.round(b.rate * 100)}%`}</span>
                        <div className="hb-bt"><i className={weak ? "weak" : undefined} style={{ height: `${Math.max((b.rate ?? 0) * 100, b.rate ? 3 : 0)}%`, animationDelay: `${i * 70}ms` }} /></div>
                        <span className="hb-bl" title={b.name}>{b.letter}</span>
                      </div>
                    );
                  })}
                </div>
                <p className="hb-foot">
                  {pattern.weakest ? `${pattern.weakest.name} is your weakest day. You missed habits on ${pattern.weakest.missed} of the last ${pattern.weakest.of}.` : "A pattern shows up here once you have a few weeks of check-ins."}
                </p>
              </div>
            )}
          </div>
        </div>
      )}
      <HabitDialog open={dialog !== null} habit={dialog?.habit ?? null} onClose={() => setDialog(null)} />
    </div>
  );
}
