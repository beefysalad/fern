"use client";

import type { KeyboardEvent } from "react";
import { habitDone } from "@/lib/fern/utils";
import { addDays, toDbDate } from "@/lib/fern/dates";
import { Icon } from "../icon";
import { useHabits } from "../hooks/habits";

export function HabitsView() {
  const { habits: H, today, habit, addHabit } = useHabits();
  const done = H.filter(habitDone).length;
  const rate = Math.round((H.reduce((a, h) => a + h.d.slice(-7).reduce((x, y) => x + y, 0), 0) / (H.length * 7 || 1)) * 100);
  const top = Math.max(0, ...H.map((h) => h.streak));
  const onKey = async (e: KeyboardEvent<HTMLInputElement>) => {
    const el = e.currentTarget;
    if (e.key === "Enter" && el.value.trim() && await addHabit(el.value)) el.value = "";
  };
  return (
    <div className="page">
      <h1>Habits</h1>
      <div className="date">Last 12 weeks. Click any day to change it.</div>
      <div className="stats">
        <div className="stat">
          <span className="lb">Done today</span>
          <div className="big">
            {done}
            <small> / {H.length}</small>
          </div>
        </div>
        <div className="stat">
          <span className="lb">Longest current streak</span>
          <div className="big">
            {top}
            <small> days</small>
          </div>
        </div>
        <div className="stat">
          <span className="lb">Last 7 days</span>
          <div className="big">{rate}%</div>
        </div>
      </div>
      {H.map((h) => {
        const n = h.d.length;
        const t = !!h.d[n - 1];
        const r30 = Math.round((h.d.slice(-30).reduce((x, y) => x + y, 0) / 30) * 100);
        const lab = (i: number) => today ? toDbDate(addDays(today, i - n + 1)).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" }) : "";
        return (
          <div className="hcard" key={h.id}>
            <div className="hcard-h">
              <h3>{h.n}</h3>
              <div className="meta">
                <span className="tg warn">
                  <Icon n="flame" />
                  {h.streak} day streak
                </span>
                <span className="tg">Best {h.best}</span>
                <span className="tg">{r30}% last 30 days</span>
              </div>
              <button className={"btn btn-sm go " + (t ? "btn-s" : "btn-a")} onClick={() => today && habit(h.id, today)}>
                {t && <Icon n="check" />}
                {t ? "Done today" : "Mark done"}
              </button>
            </div>
            <div className="hmap">
              {h.d.map((v, i) => (
                <button
                  key={i}
                  className={(v ? "on" : "") + " " + (i === n - 1 ? "today" : "")}
                  aria-label={`${lab(i)}: ${v ? "done" : "missed"}`}
                  title={lab(i)}
                  onClick={() => today && habit(h.id, addDays(today, i - n + 1))}
                />
              ))}
            </div>
          </div>
        );
      })}
      <div className="bigadd">
        <Icon n="plus" />
        <input id="habitAdd" placeholder="Add a habit, then press Enter" aria-label="Add a habit" onKeyDown={onKey} />
      </div>
    </div>
  );
}
