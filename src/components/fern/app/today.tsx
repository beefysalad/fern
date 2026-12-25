"use client";

import Link from "next/link";
import { useState, type CSSProperties, type ReactNode } from "react";
import { addDays, toDbDate } from "@/lib/fern/dates";
import { formatAmount, scheduleLabel, streakLabel } from "@/lib/fern/habit-ui";
import { buildTimeline, countdown, dayStrip, durationLabel, EVENT_COLOR, flowEntries, type TimelineEntry } from "@/lib/fern/today-ui";
import { fireAt, leadLabel, wallParts, type ReminderItem, type ReminderRule, type RemindType } from "@/lib/fern/reminders";
import { fmt, usd } from "@/lib/fern/utils";
import { whenLabel } from "@/lib/fern/money-ui";
import { pageTitle } from "@/lib/fern/page-tree";
import type { TicketCard } from "@/lib/fern/tickets";
import { focusView, wrapUpView } from "@/lib/fern/today-tickets";
import type { CalEvent } from "@/lib/fern/types";
import { BrandMark } from "../brand-mark";
import { Icon, type IconName } from "../icon";
import { useFern } from "../store";
import { TaskRow } from "./shared";
import { useAccountDay } from "../hooks/account";
import { PayAmount } from "./inline-ask";
import { useHabits } from "../hooks/habits";
import { useMoney } from "../hooks/money";
import { usePageTree } from "../hooks/pages";
import { useReminders } from "../hooks/reminders";
import { PageIntro } from "../intro/page-intro";
import { useSleep } from "../hooks/sleep";
import { fmtDuration } from "@/lib/fern/sleep";
import { SleepToday } from "./sleep-today";
import { FlowBar } from "./flow-bar";
import { HomeCard } from "./home-card";
import { BriefingCard } from "./briefing-card";
import { useFlow } from "../hooks/flow";
import { useTodayTickets } from "../hooks/today-tickets";
import { OpenTicketRows, TicketGroup } from "./projects/today-tickets";

const EVENING_FROM = 19 * 60;

function Card({ title, icon, extra, children }: { title: string; icon: IconName; extra?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="td-card">
      <header className="td-ch">
        <Icon n={icon} />
        <h3>{title}</h3>
        {extra != null && <span className="x">{extra}</span>}
      </header>
      {children}
    </section>
  );
}

/** What a widget shrinks to when it has nothing to show, so a quiet day does not fill the page with empty cards. */
function Tile({ title, big, note, action, onAction }: { title: string; big: string; note: string; action: string; onAction: () => void }) {
  return (
    <section className="td-tile">
      <header><span>{title}</span><button className="link" type="button" onClick={onAction}>{action}</button></header>
      <b>{big}</b>
      <small>{note}</small>
    </section>
  );
}

/** A small bell with the earliest reminder on an item, so you can see at a glance that it will nudge you. */
function RemindTag({ rules, ymd, minutes }: { rules: ReminderRule[]; ymd: string; minutes: number | null }) {
  if (!rules.length) return null;
  const first = [...rules].sort((a, b) => fireAt(a, { ymd, minutes }) - fireAt(b, { ymd, minutes }))[0];
  return (
    <span className="td-bl" title={rules.length > 1 ? `${rules.length} reminders` : undefined}>
      <Icon n="bell" />
      {leadLabel(first, { ymd, minutes })}
    </span>
  );
}

const TYPE_OF: Partial<Record<TimelineEntry["kind"], RemindType>> = { event: "EVENT", task: "TASK", habit: "HABIT" };

type HabitActions = Pick<ReturnType<typeof useHabits>, "toggle" | "add">;

function TimelineRow({ e, today, isNext, rules, toggle, add }: { e: TimelineEntry; today: string; isNext: boolean; rules: ReminderRule[] } & HabitActions) {
  const { toggleTask } = useFern();
  const check = e.kind !== "event" && e.kind !== "flow";
  const onCheck = () => (e.kind === "task" ? toggleTask(e.id) : e.addStep && !e.done ? add(e.id, today, e.addStep) : toggle(e.id, today));
  return (
    <div className="td-tl" style={{ "--c": e.color } as CSSProperties}>
      <span className="td-tt">{fmt(e.minutes)}</span>
      <span className="td-rail"><i /></span>
      <div className={"td-it" + (e.done ? " done" : "") + (isNext ? " next" : "")}>
        {check && <button type="button" className={"td-ck" + (e.done ? " on" : "")} aria-label={e.done ? `${e.title} done. Undo` : e.addStep ? `Add to ${e.title}` : `Mark ${e.title} done`} onClick={onCheck} />}
        <div className="td-bd">
          <b>{e.title}</b>
          <small>{e.sub}</small>
        </div>
        <RemindTag rules={rules} ymd={today} minutes={e.minutes} />
        {e.url && !e.done && <a className="btn btn-s btn-sm" href={e.url} target="_blank" rel="noopener noreferrer" aria-label={`Open the link for ${e.title}`}>Join</a>}
      </div>
    </div>
  );
}

function NextUp({ ev, now, rules, today }: { ev: CalEvent; now: number; rules: ReminderRule[]; today: string }) {
  const live = ev.start <= now;
  const color = EVENT_COLOR[ev.kind];
  return (
    <div className="td-next" style={{ "--c": color } as CSSProperties}>
      <span className="td-nic" aria-hidden="true"><Icon n="cal" /></span>
      <div className="td-nbd">
        <span className="td-ncap">{live ? `HAPPENING NOW · ENDS IN ${countdown(ev.start + ev.dur - now)}` : `NEXT UP · IN ${countdown(ev.start - now)}`}</span>
        <b>{ev.title}</b>
        <span>{fmt(ev.start)} to {fmt(ev.start + ev.dur)} · {durationLabel(ev.dur)}</span>
      </div>
      <RemindTag rules={rules} ymd={today} minutes={ev.start} />
      {ev.url && <a className="btn btn-a btn-sm" href={ev.url} target="_blank" rel="noopener noreferrer">Join meeting</a>}
    </div>
  );
}

type Tickets = { tickets: TicketCard[]; onTicketDone: (ticket: TicketCard) => void };

function FocusCard({ tickets, onTicketDone }: Tickets) {
  const { s, openTaskDialog } = useFern();
  const list = s.tasks.filter((t) => t.due != null && t.due <= 0).sort((a, b) => (a.time ?? 9999) - (b.time ?? 9999));
  const open = list.filter((t) => !t.done);
  const finished = list.filter((t) => t.done);
  const overdue = open.filter((t) => t.due! < 0);
  const dueToday = open.filter((t) => t.due === 0);
  const view = focusView({ total: list.length, open: open.length }, tickets.length);
  if (view.clear) return <Tile title="Focus" big="Clear" note="Nothing due today" action="New task" onAction={() => openTaskDialog()} />;
  return (
    <Card title="Focus" icon="tasks" extra={view.progress ? `${finished.length} of ${list.length} done` : undefined}>
      <div className="td-pad">
        {view.progress && <div className="bar"><i style={{ width: `${Math.round((finished.length / list.length) * 100)}%` }} /></div>}
        {overdue.length > 0 && <div className="td-grp bad">Overdue · {overdue.length}</div>}
        {overdue.map((t) => <TaskRow key={t.id} t={t} />)}
        {overdue.length > 0 && dueToday.length > 0 && <div className="td-grp">Today · {dueToday.length}</div>}
        {dueToday.map((t) => <TaskRow key={t.id} t={t} />)}
        {view.allDone && <div className="empty">All done. Nothing left for today.</div>}
        {tickets.length > 0 && <TicketGroup tickets={tickets} onDone={onTicketDone} />}
        {finished.length > 0 && (
          <details className="td-done">
            <summary>Done today · {finished.length}</summary>
            {finished.map((t) => <TaskRow key={t.id} t={t} />)}
          </details>
        )}
        <button className="addrow addbtn" type="button" id="focusAdd" onClick={() => openTaskDialog()}>
          <Icon n="plus" />
          New task
        </button>
      </div>
    </Card>
  );
}

/** Marks the strip puts under its axis: every three hours. */
const STRIP_TICKS = [0, 3, 6, 9, 12, 15, 18, 21, 24];
const tickLabel = (h: number) => (h === 0 || h === 24 ? "12 AM" : h === 12 ? "12 PM" : String(h % 12));

function DayStrip({ entries, now }: { entries: TimelineEntry[]; now: number }) {
  const { marks, nowPct, restOfDayFree } = dayStrip(entries, now);
  const summary = entries.length === 0 ? "Nothing scheduled yet today" : `${entries.length} item${entries.length === 1 ? "" : "s"} today, now ${fmt(now)}`;
  return (
    <div className="td-strip" role="img" aria-label={summary}>
      <div className="td-axis" />
      {restOfDayFree && <div className="td-free" style={{ left: `${nowPct}%` }} />}
      {marks.map((m) => (
        <span key={m.key}>
          <i className={`td-mk ${m.kind}`} title={m.label} style={{ left: `${m.left}%`, width: `${m.width}%`, "--c": m.color } as CSSProperties} />
          {m.lane != null && <span className={`td-sl l${m.lane}`} style={{ left: `${m.left}%`, "--c": m.color } as CSSProperties}>{m.label}</span>}
        </span>
      ))}
      <div className="td-nowl" style={{ left: `${nowPct}%` }}><span>{fmt(now)}</span></div>
      {restOfDayFree && <span className="td-freet" style={{ left: `${Math.min(nowPct + 3, 84)}%` }}>{entries.length ? "Nothing else today" : "Nothing scheduled"}</span>}
      <div className="td-ticks" aria-hidden="true">{STRIP_TICKS.map((h) => <span key={h}>{tickLabel(h)}</span>)}</div>
    </div>
  );
}

function HabitsCard({ today }: { today: string }) {
  const { goView } = useFern();
  const { due, doneCount, toggle, add } = useHabits();
  const rows = [...due].sort((x, y) => Number(x.doneToday) - Number(y.doneToday) || (x.timeMinutes ?? 1e4) - (y.timeMinutes ?? 1e4) || x.position - y.position);
  if (rows.length === 0) return <Tile title="Habits today" big="None due" note="Nothing due today" action="Open" onAction={() => goView("habits")} />;
  return (
    <Card title="Habits today" icon="flame" extra={<span className="hw-extra">{due.length ? `${doneCount} of ${due.length} done` : ""}<button type="button" className="link" onClick={() => goView("habits")}>Open</button></span>}>
      <div className="td-pad hw">
        {rows.map((h) => {
          const hasAmount = h.target != null;
          const pct = hasAmount ? Math.min(100, ((h.amountToday ?? 0) / h.target!) * 100) : 0;
          const tap = () => (hasAmount && !h.doneToday ? add(h.id, today, h.step ?? 1) : toggle(h.id, today));
          const sub = hasAmount ? `${formatAmount(h.amountToday ?? 0, h.unit)} of ${formatAmount(h.target!, h.unit)}` : h.schedule === "WEEKLY" ? `${h.weekDone} of ${h.weeklyTarget} this week` : h.streak > 0 ? `Streak: ${streakLabel(h)}` : scheduleLabel(h);
          return (
            <div className={"hw-row" + (h.doneToday ? " done" : "")} key={h.id} style={{ "--c": h.color } as CSSProperties}>
              <button
                type="button"
                className={"hw-ck" + (h.doneToday ? " on" : "")}
                style={hasAmount && !h.doneToday && pct > 0 ? { background: `conic-gradient(${h.color} ${pct}%, transparent 0)` } : undefined}
                onClick={tap}
                aria-label={hasAmount && !h.doneToday ? `Add ${formatAmount(h.step ?? 1, h.unit)} to ${h.name}` : h.doneToday ? `${h.name} done. Undo` : `Mark ${h.name} done`}
              />
              <div className="hw-nm">{h.name}<small>{sub}</small></div>
              {hasAmount && !h.doneToday ? <button type="button" className="hw-add" onClick={tap}>+{formatAmount(h.step ?? 1, h.unit)}</button> : h.timeMinutes != null && <span className="hw-tm">{fmt(h.timeMinutes)}</span>}
            </div>
          );
        })}
      </div>
    </Card>
  );
}

function DueSoonCard({ now, rulesFor }: { now: number; rulesFor: (t: RemindType, id: string) => ReminderRule[] }) {
  const { goView } = useFern();
  const { money } = useMoney();
  const soon = money.commitments.filter((c) => c.days >= 0 && c.days <= 7).slice(0, 4);
  if (soon.length === 0) return <Tile title="Due soon" big={usd(money.weekTotal, false)} note={money.overdueCount ? `${usd(money.overdueTotal, false)} overdue` : "Nothing due this week"} action="Open" onAction={() => goView("money")} />;
  return (
    <Card title="Due soon" icon="money" extra={<button type="button" className="link" onClick={() => goView("money")}>Open</button>}>
      <div className="td-pad">
        {soon.map((c) => {
          const rules = rulesFor(c.kind === "bill" ? "BILL" : "SUBSCRIPTION", c.id);
          const next = rules.map((r) => fireAt(r, { ymd: c.ymd, minutes: null })).filter((w) => w > now).sort((a, b) => a - b)[0];
          const remind = next != null ? ` · reminder ${wallParts(next).ymd === wallParts(now).ymd ? "today" : dayWord(next, now)} ${fmt(wallParts(next).minutes)}` : "";
          return (
            <div className="td-line" key={c.key}>
              <BrandMark name={c.name} size={32} />
              <div className="td-bd"><b>{c.name}</b><small>{whenLabel(c.days, c.kind === "bill" ? "Due" : "Renews")}{remind}</small></div>
              <span className="td-amt">{usd(c.amt, false)}</span>
            </div>
          );
        })}
        <div className="td-foot">{money.overdueCount ? `${usd(money.overdueTotal, false)} overdue · ` : ""}{usd(money.weekTotal, false)} due this week{money.overdueCount ? "" : " · nothing overdue"}</div>
      </div>
    </Card>
  );
}

const dayWord = (wall: number, now: number) => {
  const a = wallParts(wall).ymd, b = wallParts(now).ymd;
  return a === addDays(b, 1) ? "tomorrow" : toDbDate(a).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short" });
};

function PinnedPagesCard() {
  const { rows, loaded } = usePageTree();
  const pinned = rows.filter((r) => r.pinnedToday).sort((a, b) => +new Date(b.updatedAt) - +new Date(a.updatedAt)).slice(0, 5);
  return (
    <Card title="Pages" icon="doc" extra={pinned.length ? `${pinned.length} pinned` : undefined}>
      <div className="td-pad">
        {pinned.length ? pinned.map((p) => (
          <Link className="erow" key={p.id} href={`/pages/${p.id}`}>
            <span className="av"><Icon n="doc" /></span>
            <div className="t"><b>{pageTitle(p.title)}</b><small>Edited {new Date(p.updatedAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}</small></div>
          </Link>
        )) : <div className="empty">{loaded ? <>Pin a page to keep it here. <Link className="link" href="/pages">Open Pages</Link></> : " "}</div>}
      </div>
    </Card>
  );
}

function WrapUp({ today, onTimeline, tickets, onTicketDone }: { today: string; onTimeline: () => void } & Tickets) {
  const { s, rescheduleTask, toggleTask } = useFern();
  const { due, toggle, add } = useHabits();
  const { items } = useReminders();
  const tasks = s.tasks.filter((t) => t.due === 0);
  const openTasks = s.tasks.filter((t) => !t.done && t.due != null && t.due <= 0);
  const openHabits = due.filter((h) => !h.doneToday);
  const total = tasks.length + due.length;
  const finished = tasks.filter((t) => t.done).length + due.filter((h) => h.doneToday).length;
  const pct = total ? Math.round((finished / total) * 100) : 100;
  const view = wrapUpView({ tasks: openTasks.length, habits: openHabits.length }, tickets.length, { finished, total });
  const tomorrow = addDays(today, 1);
  const rows: { key: string; minutes: number | null; title: string; sub: string }[] = [
    ...items.filter((i: ReminderItem) => i.state === "soon" && wallParts(i.fireAt).ymd === tomorrow).map((i) => ({ key: i.key, minutes: wallParts(i.fireAt).minutes, title: "Reminder: " + i.headline, sub: i.target.detail ?? "" })),
    ...s.events.filter((v) => v.day === 1).map((v) => ({ key: v.id + ":1", minutes: v.start, title: v.title, sub: `Event · ${durationLabel(v.dur)}` })),
  ].sort((a, b) => (a.minutes ?? 0) - (b.minutes ?? 0));
  const tomorrowTasks = s.tasks.filter((t) => !t.done && t.due === 1);
  return (
    <>
      <div className="td-wrap">
        <span className="td-ring" style={{ background: `conic-gradient(var(--good) 0 ${pct}%, var(--bg) 0)` }}><b>{finished}/{total}</b></span>
        <div>
          <b>{view.title}</b>
          <p>{view.note}</p>
        </div>
        <button type="button" className="btn btn-s btn-sm" onClick={onTimeline}>See today&apos;s timeline</button>
      </div>
      <Card title="Still open" icon="tasks" extra="Move to tomorrow, or finish tonight">
        <div className="td-pad">
          {view.empty && <div className="empty">Nothing left open.</div>}
          {openTasks.map((t) => (
            <div className="td-line" key={t.id}>
              <button type="button" className="td-ck" aria-label={`Mark ${t.title} done`} onClick={() => toggleTask(t.id)} />
              <div className="td-bd"><b>{t.title}</b><small>Task · {t.due! < 0 ? "overdue" : "was due today"}</small></div>
              <button type="button" className="btn btn-s btn-sm" onClick={() => rescheduleTask(t.id, 1)}>Tomorrow</button>
              <button type="button" className="btn btn-s btn-sm" onClick={() => toggleTask(t.id)}>Done</button>
            </div>
          ))}
          {openHabits.map((h) => (
            <div className="td-line" key={h.id}>
              <span className="td-ck" style={{ cursor: "default", borderColor: h.color }} aria-hidden="true" />
              <div className="td-bd"><b>{h.name}</b><small>{h.target != null ? `${formatAmount(h.amountToday ?? 0, h.unit)} of ${formatAmount(h.target, h.unit)}` : `Habit${h.timeMinutes != null ? " · " + fmt(h.timeMinutes) : ""}${h.streak > 0 ? " · " + streakLabel(h) : ""}`}</small></div>
              {h.target != null ? <button type="button" className="btn btn-s btn-sm" onClick={() => add(h.id, today, h.step ?? 1)}>+{formatAmount(h.step ?? 1, h.unit)}</button> : <button type="button" className="btn btn-a btn-sm" onClick={() => toggle(h.id, today)}>Mark done</button>}
            </div>
          ))}
          <OpenTicketRows tickets={tickets} onDone={onTicketDone} />
        </div>
      </Card>
      <Card title="Tomorrow" icon="cal" extra={toDbDate(tomorrow).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "long" })}>
        <div className="td-pad">
          {rows.map((r) => (
            <div className="td-line" key={r.key}>
              <span className="td-tm">{r.minutes != null ? fmt(r.minutes) : ""}</span>
              <div className="td-bd"><b>{r.title}</b>{r.sub && <small>{r.sub}</small>}</div>
            </div>
          ))}
          {tomorrowTasks.length > 0 && (
            <div className="td-line">
              <span className="td-tm">Anytime</span>
              <div className="td-bd"><b>{tomorrowTasks.length} task{tomorrowTasks.length === 1 ? "" : "s"} due</b><small>{tomorrowTasks.slice(0, 2).map((t) => t.title).join(" · ")}{tomorrowTasks.length > 2 ? ` and ${tomorrowTasks.length - 2} more` : ""}</small></div>
            </div>
          )}
          {rows.length === 0 && tomorrowTasks.length === 0 && <div className="empty">Nothing planned for tomorrow yet.</div>}
        </div>
      </Card>
    </>
  );
}

export function TodayView({ briefingHello = null }: { briefingHello?: ReactNode }) {
  const { s } = useFern();
  const { today, now } = useAccountDay();
  const { habits, due, doneCount, toggle, add } = useHabits();
  const { money, pay } = useMoney();
  /** The bill due today whose amount is being asked. */
  const [paying, setPaying] = useState<string | null>(null);
  const sleep = useSleep();
  const flow = useFlow();
  const { tickets, complete } = useTodayTickets();
  const { rulesFor } = useReminders();
  const [timeline, setTimeline] = useState(false);

  if (!today || !now) return <div className="page td"><h1>Today</h1></div>;
  const m = now.minutes;
  const hello = m < 12 * 60 ? "Good morning" : m < 18 * 60 ? "Good afternoon" : "Good evening";
  const date = toDbDate(today).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "long", month: "long", day: "numeric" });
  const evening = m >= EVENING_FROM && !timeline;

  const events = s.events.filter((v) => v.day === 0);
  const flowRows = flowEntries(flow.summary?.todaySessions ?? [], flow.summary?.prefs.timeZone ?? "UTC");
  const entries = buildTimeline({ events, tasks: s.tasks, habits, now: m, flows: flowRows });
  const anytime = s.tasks.filter((t) => !t.done && t.due === 0 && t.time == null);
  const billsToday = money.commitments.filter((c) => c.kind === "bill" && c.days === 0);
  const eventsLeft = events.filter((v) => v.start + v.dur > m);
  const tasksDue = s.tasks.filter((t) => !t.done && t.due != null && t.due <= 0).length;
  const habitsToGo = due.length - doneCount;
  const focusEvent = [...eventsLeft].sort((a, b) => a.start - b.start)[0];
  const nextKey = entries.find((e) => !e.done && e.minutes >= m)?.key;
  // Finished Flow sessions live on the strip alone; every other entry is still a row you can act on.
  const rows = entries.filter((e) => e.kind !== "flow");
  const nowAt = rows.findIndex((e) => e.minutes > m);
  const lastNight = sleep.summary?.lastNight;

  return (
    <div className="page td">
      <PageIntro page="today" />
      <div className="td-head">
        <div>
          <h1>{hello}</h1>
          <div className="date">{date}</div>
        </div>
        <div className="td-chips" data-tour="today-chips">
          <span className="td-chip"><b>{eventsLeft.length}</b> event{eventsLeft.length === 1 ? "" : "s"} left</span>
          <span className="td-chip"><b>{tasksDue}</b> task{tasksDue === 1 ? "" : "s"} due</span>
          {tickets.length > 0 && <span className="td-chip"><b>{tickets.length}</b> ticket{tickets.length === 1 ? "" : "s"}</span>}
          {billsToday.length > 0 && <span className="td-chip"><b>{billsToday.length === 1 ? usd(billsToday[0].amt, false) : billsToday.length}</b> {billsToday.length === 1 ? "bill today" : "bills today"}</span>}
          <span className="td-chip"><b>{Math.max(0, habitsToGo)}</b> habit{habitsToGo === 1 ? "" : "s"} to go</span>
          {lastNight && <span className="td-chip"><b>{fmtDuration(lastNight.minutes)}</b> slept</span>}
          {(flow.summary?.todayMinutes ?? 0) > 0 && <span className="td-chip"><b>{fmtDuration(flow.summary!.todayMinutes)}</b> in flow</span>}
        </div>
        {m >= EVENING_FROM && (
          <div className="seg" role="group" aria-label="Today view">
            <button type="button" className={evening ? "on" : ""} aria-pressed={evening} onClick={() => setTimeline(false)}>Wrap-up</button>
            <button type="button" className={!evening ? "on" : ""} aria-pressed={!evening} onClick={() => setTimeline(true)}>Timeline</button>
          </div>
        )}
      </div>
      <SleepToday />

      <div className="td-main">
        <BriefingCard hello={briefingHello} />
        <FlowBar />
        {evening ? (
          <WrapUp today={today} onTimeline={() => setTimeline(true)} tickets={tickets} onTicketDone={complete} />
        ) : (
          <>
            {focusEvent && <NextUp ev={focusEvent} now={m} today={today} rules={rulesFor("EVENT", focusEvent.id)} />}
            <Card title="Your day" icon="clock" extra="The whole day at a glance">
              <DayStrip entries={entries} now={m} />
              {(anytime.length > 0 || billsToday.length > 0) && (
                <div className="td-any">
                  <span>Anytime today</span>
                  {anytime.map((t) => <ChipTask key={t.id} id={t.id} title={t.title} />)}
                  {billsToday.map((c) => (
                    <span className="td-chip sm" key={c.key}>
                      {c.name} {usd(c.amt, false)}
                      <button type="button" className="link" onClick={() => (c.varies ? setPaying(c.id) : pay(c.id))} aria-label={`Mark ${c.name} as paid`}>Mark paid</button>
                    </span>
                  ))}
                  {billsToday.filter((c) => c.id === paying).map((c) => (
                    <PayAmount key={c.key} name={c.name} amount={c.amt} onPay={(cents) => { setPaying(null); pay(c.id, cents); }} onCancel={() => setPaying(null)} />
                  ))}
                </div>
              )}
              {rows.map((e, i) => (
                <div key={e.key}>
                  {i === nowAt && <div className="td-now"><span>{fmt(m)}</span><div /></div>}
                  <TimelineRow e={e} today={today} isNext={e.key === nextKey} toggle={toggle} add={add} rules={TYPE_OF[e.kind] ? rulesFor(TYPE_OF[e.kind]!, e.id) : []} />
                </div>
              ))}
              {rows.length > 0 && nowAt === -1 && <div className="td-now"><span>{fmt(m)}</span><div /></div>}
            </Card>
          </>
        )}
      </div>
      <div className="td-cols">
        <FocusCard tickets={tickets} onTicketDone={complete} />
        <aside className="td-side" aria-label="At a glance">
          <HomeCard />
          <HabitsCard today={today} />
        </aside>
        <div className="td-pair">
          <DueSoonCard now={now.wall} rulesFor={rulesFor} />
          <PinnedPagesCard />
        </div>
      </div>
    </div>
  );
}

function ChipTask({ id, title }: { id: string; title: string }) {
  const { toggleTask } = useFern();
  return (
    <button type="button" className="td-chip sm btn-chip" onClick={() => toggleTask(id)} aria-label={`Mark ${title} done`}>
      <span className="td-ck mini" aria-hidden="true" />
      {title}
    </button>
  );
}
