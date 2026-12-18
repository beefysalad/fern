"use client";

import { useEffect, useRef, useState } from "react";
import { clamp, dateOf, DAYS, evCls, fmt, nowMin } from "@/lib/fern/utils";
import { Icon } from "../icon";
import { useFern } from "../store";
import { PageIntro } from "../intro/page-intro";
import { PageHeader } from "./shared";

/** The grid runs midnight to midnight, one hour is PX pixels tall. */
const H0 = 0, H1 = 24, PX = 48;

export function CalendarView() {
  const { s, setWk, openEvent, newEvent } = useFern();
  const cal = useRef<HTMLDivElement>(null);
  // On a phone the grid shows one day at a time; this is which of the week's seven. Wide screens ignore it.
  const [pick, setPick] = useState(() => (new Date().getDay() + 6) % 7);
  // The whole day is on the grid, so a night shift or a 2 AM flight shows up. It opens near the current time
  // (two hours earlier, so a little of the morning is in view), or at 6 AM when looking at another week.
  useEffect(() => {
    if (!cal.current) return;
    const hour = s.wk === 0 ? Math.min(Math.max(Math.floor(nowMin() / 60) - 2, 0), H1 - 8) : 6;
    cal.current.scrollTop = hour * PX;
    // Only on arrival: scrolling again whenever the week changes would fight the person's own scrolling.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const n = nowMin();
  const mon = -((new Date().getDay() + 6) % 7) + s.wk * 7;
  const days = [...Array(7)].map((_, i) => mon + i);
  const sel = (i: number) => (i === pick ? " sel" : "");
  const a = dateOf(days[0]);
  const b = dateOf(days[6]);
  const ttl =
    a.getMonth() === b.getMonth()
      ? a.toLocaleDateString("en-US", { month: "long", year: "numeric" })
      : a.toLocaleDateString("en-US", { month: "short" }) + " – " + b.toLocaleDateString("en-US", { month: "short", year: "numeric" });

  return (
    <div className="page" style={{ maxWidth: 1200 }}>
      <PageIntro page="calendar" />
      <PageHeader
        title={ttl}
        sub={`${a.toLocaleDateString("en-US", { month: "short", day: "numeric" })} to ${b.toLocaleDateString("en-US", { month: "short", day: "numeric" })}`}
        tools={
          <>
            <button className="btn btn-s btn-sm" aria-label="Previous week" onClick={() => setWk(-1)}>
              <Icon n="chevl" />
            </button>
            <button className="btn btn-s btn-sm" onClick={() => { setWk(0); setPick((new Date().getDay() + 6) % 7); }} data-tour="cal-week">
              Today
            </button>
            <button className="btn btn-s btn-sm" aria-label="Next week" onClick={() => setWk(1)}>
              <Icon n="chevr" />
            </button>
          </>
        }
        action={{ label: "New event", onClick: newEvent, tour: "cal-new" }}
      />
      <div className="cal-strip" role="group" aria-label="Day of the week">
        {days.map((o, i) => {
          const d = dateOf(o);
          return (
            <button key={o} type="button" className={"cal-sd" + sel(i) + (o === 0 ? " tdy" : "")} aria-pressed={i === pick} aria-label={d.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })} onClick={() => setPick(i)}>
              <small>{DAYS[d.getDay()]}</small>
              <b>{d.getDate()}</b>
            </button>
          );
        })}
      </div>
      <div className="cal" ref={cal}>
        <div className="cal-in">
          <div className="cal-top">
            <div className="cal-h">
              <div />
              {days.map((o, i) => {
                const d = dateOf(o);
                return (
                  <div key={o} className={(o === 0 ? "tdy" : "") + sel(i)}>
                    {DAYS[d.getDay()]}
                    <b>{d.getDate()}</b>
                  </div>
                );
              })}
            </div>
            <div className="cal-ad">
              <div>due</div>
              {days.map((o, i) => {
                // Tasks with no time of day. Timed reminders sit on the grid.
                const ts = s.tasks.filter((t) => t.due === o && !t.done && (t.time == null || t.time < H0 * 60 || t.time >= H1 * 60));
                return (
                  <div key={o} className={sel(i).trim()}>
                    {ts.slice(0, 2).map((t) => (
                      <span className="adchip" key={t.id} title={t.title}>
                        {t.time != null ? fmt(t.time) + " " : ""}
                        {t.title}
                      </span>
                    ))}
                    {ts.length > 2 && <span className="adchip">+{ts.length - 2} more</span>}
                  </div>
                );
              })}
            </div>
          </div>
          <div className="cal-b">
            <div className="cal-gut" style={{ height: (H1 - H0) * PX }}>
              {[...Array(H1 - H0)].map((_, i) => {
                const h = H0 + i;
                return (
                  <span key={h} style={{ top: i * PX + 3 }}>
                    {h % 12 || 12} {h < 12 ? "AM" : "PM"}
                  </span>
                );
              })}
            </div>
            {days.map((o, i) => (
              <div
                key={o}
                className={"cal-col" + (o === 0 ? " tdy" : "") + sel(i)}
                style={{ height: (H1 - H0) * PX }}
                onClick={(e) => {
                  const r = e.currentTarget.getBoundingClientRect();
                  openEvent({
                    day: o,
                    start: clamp(Math.floor((e.clientY - r.top) / (PX / 2)) * 30 + H0 * 60, H0 * 60, H1 * 60 - 30),
                    dur: 60,
                    kind: "meeting",
                    title: "",
                    isNew: true,
                  });
                }}
              >
                {s.events
                  .filter((v) => v.day === o)
                  .map((v) => {
                    const top = ((v.start - H0 * 60) / 60) * PX;
                    return (
                      <div key={v.id + ":" + v.day}>
                        <button
                          className={"cev " + evCls(v.kind) + (v.url ? " has-link" : "")}
                          style={{ top, height: Math.max(22, (v.dur / 60) * PX - 2) }}
                          onClick={(e) => {
                            e.stopPropagation();
                            openEvent({ id: v.id, day: v.day, start: v.start, dur: v.dur, fullDur: v.fullDur, kind: v.kind, title: v.title, url: v.url, repeat: v.repeat, until: v.until, anchor: v.anchor, readOnly: v.readOnly, source: v.source, imported: v.imported, isNew: false });
                          }}
                        >
                          <b>
                            {v.repeat !== "none" && <Icon n="repeat" />}
                            {v.title}
                          </b>
                          {v.dur >= 60 && <small>{fmt(v.start)}</small>}
                        </button>
                        {v.url && (
                          <a
                            className="cev-join"
                            href={v.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={"Open the link for " + v.title}
                            title="Open meeting link"
                            style={{ top: top + 1 }}
                            onClick={(e) => e.stopPropagation()}
                          >
                            <Icon n="link" />
                          </a>
                        )}
                      </div>
                    );
                  })}
                {s.tasks
                  .filter((t) => t.due === o && t.time != null && !t.done && t.time >= H0 * 60 && t.time < H1 * 60)
                  .map((t) => (
                    <div className="crem" key={t.id} style={{ top: ((t.time! - H0 * 60) / 60) * PX }}>
                      <Icon n="bell" />
                      {t.title}
                    </div>
                  ))}
                {o === 0 && n >= H0 * 60 && n < H1 * 60 && <div className="cal-now" style={{ top: ((n - H0 * 60) / 60) * PX }} />}
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="hint" style={{ margin: "10px 0 0" }}>
        Click or tap an empty slot to add an event, or an event to edit it. Dashed items are task reminders.
      </div>
    </div>
  );
}
