"use client";

import { useEffect, useState, type KeyboardEvent, type ReactNode } from "react";
import { CAT } from "@/lib/fern/data";
import type { WidgetKey } from "@/lib/fern/types";
import { DAYS, dueLabel, evCls, fmt, greeting, nowMin, todayEv, usd } from "@/lib/fern/utils";
import { Icon, type IconName } from "../icon";
import { useFern } from "../store";
import { BillRow, TaskRow } from "./shared";
import { useHabits } from "../hooks/habits";
import { useMoney } from "../hooks/money";
import { addDays, toDbDate } from "@/lib/fern/dates";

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
  const { s, addFromInput, openTaskDialog } = useFern();
  const list = s.tasks
    .filter((t) => t.due != null && t.due <= 0)
    .sort((a, b) => Number(a.done) - Number(b.done) || (a.time ?? 9999) - (b.time ?? 9999));
  const done = list.filter((t) => t.done).length;
  const pct = list.length ? Math.round((done / list.length) * 100) : 0;
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    const el = e.currentTarget;
    if (e.key === "Enter" && el.value.trim()) {
      addFromInput(el.value, "focus");
      el.value = "";
    }
  };
  return (
    <Widget id="focus" title="Focus" icon="tasks" extra={`${done} of ${list.length} done`} span={6} dnd={dnd}>
      <div className="bar">
        <i style={{ width: `${pct}%` }} />
      </div>
      {list.length ? list.map((t) => <TaskRow key={t.id} t={t} />) : <div className="empty">Nothing due today.</div>}
      <div className="addrow">
        <Icon n="plus" />
        <input id="focusAdd" placeholder="Add a task" aria-label="Add a task" onKeyDown={onKey} />
        <button
          className="btn btn-s btn-sm"
          type="button"
          onClick={(e) => {
            const input = e.currentTarget.parentElement?.querySelector("input");
            openTaskDialog(input?.value ?? "");
            if (input) input.value = "";
          }}
        >
          Details
        </button>
      </div>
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
            key={v.id}
            className={"ev " + evCls(v.kind)}
            style={{ top: ((v.start - H0 * 60) / 60) * PX, height: Math.max(24, (v.dur / 60) * PX - 3) }}
          >
            <b style={{ fontWeight: 500 }}>{v.title}</b>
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
  const { habits, today, habit } = useHabits();
  const lab = [...Array(7)].map((_, i) => today ? DAYS[toDbDate(addDays(today, i - 6)).getUTCDay()][0] : "");
  return (
    <Widget id="habits" title="Habits" icon="flame" extra="This week" span={4} dnd={dnd}>
      <div className="hab">
        <span />
        {lab.map((l, i) => (
          <span className="dh" key={i}>
            {l}
          </span>
        ))}
        {habits.map((h, hi) => [
          <span className="nm" key={"n" + hi}>
            {h.n}
            <small>{h.streak} day streak</small>
          </span>,
          ...h.d.slice(-7).map((v, di) => (
            <button
              key={`${hi}-${di}`}
              className={"hc" + (v ? " on" : "")}
              aria-label={`${h.n} ${v ? "done" : "not done"}`}
              onClick={() => today && habit(h.id, addDays(today, di - 6))}
            />
          )),
        ])}
      </div>
    </Widget>
  );
}

function WMoney({ dnd }: { dnd: Dnd }) {
  const { goView } = useFern();
  const { money } = useMoney();
  const sp = money.spent, b = money.budget, den = Math.max(sp, b, 1);
  const bills = money.bills.filter((b) => !b.paid).slice(0, 3);
  const subs = [...money.subs].sort((x, y) => x.renew - y.renew).slice(0, 3);
  const cats = money.cats;
  return (
    <Widget
      id="money" title="Money" icon="money" span={12} dnd={dnd}
      extra={<button className="link" onClick={() => goView("money")}>Open</button>}
    >
      <div className="mny">
        <div>
          <h4>Spent this month</h4>
          <div className="big">
            {usd(sp, false)} <small>of {usd(b, false)}</small>
          </div>
          <div className="stack">
            {cats.map(([c, v]) => (
              <i key={c} style={{ width: `${(v / den) * 100}%`, background: CAT[c] }} title={c} />
            ))}
          </div>
          <div className="legend">
            {cats.slice(0, 5).map(([c, v]) => (
              <span key={c}>
                <span className="dot" style={{ background: CAT[c] }} />
                {c} {usd(v, false)}
              </span>
            ))}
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
