"use client";

import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import type { WidgetKey } from "@/lib/fern/types";
import { dueLabel, evCls, fmt, greeting, nowMin, todayEv, usd } from "@/lib/fern/utils";
import { Icon, type IconName } from "../icon";
import { useFern } from "../store";
import { BillRow, TaskRow } from "./shared";
import { useHabits } from "../hooks/habits";
import { useMoney } from "../hooks/money";
import { BrandMark } from "../brand-mark";
import { formatAmount, scheduleLabel, streakLabel } from "@/lib/fern/habit-ui";

function Widget({
  id, title, icon, extra, span, children, dnd,
}: {
  id: WidgetKey; title: string; icon: IconName; extra?: ReactNode; span: number; children: ReactNode;
  dnd: ReturnType<typeof useDnd>;
}) {
  const { armed, dragId, overId, setArmed, setDragId, setOverId, drop } = dnd;
  return (
    <section
      className={`w wc-${span}` + (dragId === id ? " dragging" : "") + (overId === id && dragId !== id ? " over" : "")}
      data-w={id}
      draggable={armed === id}
      onDragStart={(e) => {
        setDragId(id);
        e.dataTransfer.effectAllowed = "move";
        try {
          e.dataTransfer.setData("text/plain", id);
        } catch {}
      }}
      onDragOver={(e) => {
        if (!dragId) return;
        e.preventDefault();
        setOverId(id);
      }}
      onDrop={(e) => {
        if (!dragId) return;
        e.preventDefault();
        drop(id);
      }}
      onDragEnd={() => {
        setDragId(null);
        setOverId(null);
        setArmed(null);
      }}
    >
      <header className="wh">
        <span className="grip" title="Drag to reorder" onMouseDown={() => setArmed(id)}>
          <Icon n="grip" />
        </span>
        <Icon n={icon} />
        <h3>{title}</h3>
        {extra != null && <span className="x">{extra}</span>}
      </header>
      <div className="wb">{children}</div>
    </section>
  );
}

function useDnd() {
  const { reorder } = useFern();
  const [armed, setArmed] = useState<WidgetKey | null>(null);
  const [dragId, setDragId] = useState<WidgetKey | null>(null);
  const [overId, setOverId] = useState<WidgetKey | null>(null);
  useEffect(() => {
    const up = () => setArmed(null);
    document.addEventListener("mouseup", up);
    return () => document.removeEventListener("mouseup", up);
  }, []);
  const drop = (to: WidgetKey) => {
    if (dragId) reorder(dragId, to);
    setDragId(null);
    setOverId(null);
    setArmed(null);
  };
  return { armed, dragId, overId, setArmed, setDragId, setOverId, drop };
}

type Dnd = ReturnType<typeof useDnd>;

function WFocus({ dnd }: { dnd: Dnd }) {
  const { s, openTaskDialog } = useFern();
  const list = s.tasks
    .filter((t) => t.due != null && t.due <= 0)
    .sort((a, b) => Number(a.done) - Number(b.done) || (a.time ?? 9999) - (b.time ?? 9999));
  const done = list.filter((t) => t.done).length;
  const pct = list.length ? Math.round((done / list.length) * 100) : 0;
  return (
    <Widget id="focus" title="Focus" icon="tasks" extra={`${done} of ${list.length} done`} span={6} dnd={dnd}>
      <div className="bar">
        <i style={{ width: `${pct}%` }} />
      </div>
      {list.length ? list.map((t) => <TaskRow key={t.id} t={t} />) : <div className="empty">Nothing due today.</div>}
      <button className="addrow addbtn" type="button" id="focusAdd" onClick={() => openTaskDialog()}>
        <Icon n="plus" />
        New task
      </button>
    </Widget>
  );
}

function WSchedule({ dnd }: { dnd: Dnd }) {
  const { s } = useFern();
  const H0 = 8, H1 = 19, PX = 44, n = nowMin();
  const evs = todayEv(s);
  const hrs = [];
  for (let x = H0; x <= H1; x++) hrs.push(x);
  return (
    <Widget id="schedule" title="Schedule" icon="cal" extra={`${evs.length} events`} span={6} dnd={dnd}>
      <div className="tl" style={{ height: (H1 - H0) * PX + 10 }}>
        {hrs.map((x) => (
          <div key={x} className="hr" style={{ top: (x - H0) * PX }}>
            <span>
              {x % 12 || 12} {x < 12 ? "AM" : "PM"}
            </span>
          </div>
        ))}
        {evs.map((v) => (
          <div
            key={v.id + ":" + v.day}
            className={"ev " + evCls(v.kind) + (v.url ? " has-link" : "")}
            style={{ top: ((v.start - H0 * 60) / 60) * PX, height: Math.max(24, (v.dur / 60) * PX - 3) }}
          >
            <b style={{ fontWeight: 500 }}>
              {v.repeat !== "none" && <Icon n="repeat" />}
              {v.title}
            </b>
            {v.url && (
              <a className="ev-join" href={v.url} target="_blank" rel="noopener noreferrer" aria-label={"Open the link for " + v.title} title="Open meeting link">
                <Icon n="link" />
              </a>
            )}
            {v.dur >= 45 && (
              <small>
                {fmt(v.start)} – {fmt(v.start + v.dur)}
              </small>
            )}
          </div>
        ))}
        {n >= H0 * 60 && n <= H1 * 60 && <div className="now" style={{ top: ((n - H0 * 60) / 60) * PX }} />}
      </div>
    </Widget>
  );
}

function WInbox({ dnd }: { dnd: Dnd }) {
  const { s, mailAdd } = useFern();
  const items = s.emails.filter((e) => e.act && !e.added);
  return (
    <Widget id="inbox" title="Needs action" icon="mail" extra={`${items.length} from email`} span={4} dnd={dnd}>
      {items.length ? (
        items.map((e) => (
          <div className="erow" key={e.id}>
            <span className="av" style={{ background: `color-mix(in srgb,${e.col} 16%,transparent)`, color: e.col }}>
              {e.from[0]}
            </span>
            <div className="t">
              <b>{e.act!.title}</b>
              <small>
                {e.from} · {dueLabel(e.act!.due)}
              </small>
            </div>
            <button className="link" onClick={() => mailAdd(e.id)}>
              Add
            </button>
          </div>
        ))
      ) : (
        <div className="empty">All caught up.</div>
      )}
    </Widget>
  );
}

function WRem({ dnd }: { dnd: Dnd }) {
  const { s, snooze } = useFern();
  const n = nowMin();
  const r = s.tasks
    .filter((t) => !t.done && t.time != null && (t.due === 0 || t.due === 1))
    .sort((a, b) => a.due! - b.due! || a.time! - b.time!);
  return (
    <Widget id="reminders" title="Reminders" icon="bell" extra={`${r.length} upcoming`} span={4} dnd={dnd}>
      {r.length ? (
        r.map((t) => {
          const late = t.due === 0 && t.time! <= n;
          return (
            <div className="remrow" key={t.id}>
              <span className={"tm" + (late ? " due" : "")}>
                {t.due === 1 ? "Tmrw " : ""}
                {fmt(t.time!)}
              </span>
              <span className="tt">{t.title}</span>
              <button className="link" onClick={() => snooze(t.id)}>
                Snooze
              </button>
            </div>
          );
        })
      ) : (
        <div className="empty">No reminders set.</div>
      )}
    </Widget>
  );
}

function WHabits({ dnd }: { dnd: Dnd }) {
  const { goView } = useFern();
  const { due, doneCount, today, toggle, add } = useHabits();
  const rows = [...due].sort((x, y) => Number(x.doneToday) - Number(y.doneToday) || (x.timeMinutes ?? 1e4) - (y.timeMinutes ?? 1e4) || x.position - y.position);
  return (
    <Widget
      id="habits" title="Habits today" icon="flame" span={4} dnd={dnd}
      extra={
        <span className="hw-extra">
          {due.length ? `${doneCount} of ${due.length} done` : ""}
          <button className="link" onClick={() => goView("habits")}>Open</button>
        </span>
      }
    >
      {rows.length === 0 && <div className="empty">Nothing due today.</div>}
      <div className="hw">
        {today && rows.map((h) => {
          const hasAmount = h.target != null;
          const pct = hasAmount ? Math.min(100, ((h.amountToday ?? 0) / h.target!) * 100) : 0;
          const tap = () => (hasAmount && !h.doneToday ? add(h.id, today, h.step ?? 1) : toggle(h.id, today));
          const sub = hasAmount ? `${formatAmount(h.amountToday ?? 0, h.unit)} of ${formatAmount(h.target!, h.unit)}` : h.schedule === "WEEKLY" ? `${h.weekDone} of ${h.weeklyTarget} this week` : h.streak > 0 ? `Streak: ${streakLabel(h)}` : scheduleLabel(h);
          return (
            <div className={"hw-row" + (h.doneToday ? " done" : "")} key={h.id} style={{ "--c": h.color } as CSSProperties}>
              <button
                className={"hw-ck" + (h.doneToday ? " on" : "")}
                style={hasAmount && !h.doneToday && pct > 0 ? { background: `conic-gradient(${h.color} ${pct}%, transparent 0)` } : undefined}
                onClick={tap}
                aria-label={hasAmount && !h.doneToday ? `Add ${formatAmount(h.step ?? 1, h.unit)} to ${h.name}` : h.doneToday ? `${h.name} done. Undo` : `Mark ${h.name} done`}
              />
              <div className="hw-nm">
                {h.name}
                <small>{sub}</small>
              </div>
              {hasAmount && !h.doneToday ? <button className="hw-add" onClick={tap}>+{formatAmount(h.step ?? 1, h.unit)}</button> : h.timeMinutes != null && <span className="hw-tm">{fmt(h.timeMinutes)}</span>}
            </div>
          );
        })}
      </div>
    </Widget>
  );
}

function WMoney({ dnd }: { dnd: Dnd }) {
  const { goView } = useFern();
  const { money } = useMoney();
  const bills = money.bills.filter((b) => !b.paid).sort((x, y) => x.due - y.due).slice(0, 3);
  const subs = [...money.subs].sort((x, y) => x.renew - y.renew).slice(0, 3);
  const late = money.overdueCount > 0;
  return (
    <Widget
      id="money" title="Money" icon="money" span={12} dnd={dnd}
      extra={<button className="link" onClick={() => goView("money")}>Open</button>}
    >
      <div className="mny">
        <div>
          <h4>Due this week</h4>
          <div className="big">
            {usd(money.weekTotal, false)} <small>{money.weekCount} {money.weekCount === 1 ? "item" : "items"}</small>
          </div>
          <div className="legend">
            <span style={late ? { color: "var(--bad)" } : undefined}>
              {late ? `${usd(money.overdueTotal, false)} overdue` : "Nothing overdue"}
            </span>
            <span>{usd(money.monthTotal, false)} in the next 30 days</span>
          </div>
        </div>
        <div>
          <h4>Bills coming up</h4>
          {bills.length ? bills.map((x) => <BillRow key={x.id} b={x} />) : <div className="empty">All paid.</div>}
        </div>
        <div>
          <h4>Subscriptions renewing</h4>
          {subs.map((x) => (
            <div className="brow" key={x.id}>
              <BrandMark name={x.name} size={28} />
              <div className="t">
                {x.name}
                <small>{dueLabel(x.renew)}</small>
              </div>
              <span className="amt">{usd(x.amt)}</span>
            </div>
          ))}
        </div>
      </div>
    </Widget>
  );
}

function Brief() {
  const { s } = useFern();
  const due = s.tasks.filter((t) => !t.done && t.due != null && t.due <= 0).length;
  const n = nowMin();
  const evs = todayEv(s);
  const nx = evs.filter((v) => v.start > n).sort((a, b) => a.start - b.start)[0];
  const need = s.emails.filter((e) => e.act && !e.added).length;
  return (
    <>
      <b>
        {due} task{due === 1 ? "" : "s"}
      </b>{" "}
      still due today and <b>{evs.length} events</b> on the calendar.{" "}
      {nx ? (
        <>
          Next up is <b>{nx.title}</b> at {fmt(nx.start)}.
        </>
      ) : (
        "No more meetings today."
      )}{" "}
      {need ? (
        <>
          <b>
            {need} email{need === 1 ? "" : "s"}
          </b>{" "}
          ha{need === 1 ? "s" : "ve"} action items waiting in your inbox.
        </>
      ) : (
        "Your inbox has nothing waiting on you."
      )}
    </>
  );
}

export function TodayView() {
  const { s } = useFern();
  const dnd = useDnd();
  const d = new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });
  const W: Record<WidgetKey, (p: { dnd: Dnd }) => ReactNode> = {
    focus: WFocus, schedule: WSchedule, inbox: WInbox, reminders: WRem, habits: WHabits, money: WMoney,
  };
  return (
    <div className="page">
      <h1>{greeting()}</h1>
      <div className="date">{d}</div>
      <div className="callout">
        <Icon n="spark" />
        <div>
          <Brief />
        </div>
      </div>
      <div className="grid" id="grid">
        {s.order.map((k) => {
          const C = W[k];
          return <C key={k} dnd={dnd} />;
        })}
      </div>
    </div>
  );
}
