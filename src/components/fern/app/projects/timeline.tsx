"use client";

import Link from "next/link";
import { useLayoutEffect, useMemo, useRef, type CSSProperties } from "react";
import { diffDays } from "@/lib/fern/dates";
import { bulkEdit } from "@/lib/fern/list-view";
import { dayName } from "@/lib/fern/project-view";
import { barOf, scaleOf, timelineLanes } from "@/lib/fern/timeline";
import { refOf, type BulkChange, type TicketCard } from "@/lib/fern/tickets";
import { FieldMenu, useFieldMenu } from "./field-menu";
import { LaneHead, partsOf } from "./lane-head";
import { TicketId } from "./ticket-bits";
import { ticketHref } from "./ticket-card";
import { StatusIcon } from "./ticket-marks";
import "./timeline.css";

/** A bar this wide has room for its dates. */
const ROOM = 118;

/** Epics and their tickets over time. Dates are changed on the ticket. */
export function Timeline({ tickets, all, shut, narrowed, today, onShut, onEdit }: {
  tickets: TicketCard[]; all: TicketCard[]; shut: string[]; narrowed: boolean; today: string; onShut: (shut: string[]) => void; onEdit: (changes: BulkChange[], message: string) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const { asked, ask, close } = useFieldMenu();
  const lanes = useMemo(() => timelineLanes(tickets, all, narrowed), [tickets, all, narrowed]);
  const scale = useMemo(() => scaleOf(lanes.flatMap((l) => [...l.tickets, ...(l.epic ? [l.epic] : [])]).flatMap((t) => [t.startDate, t.dueDate]).filter((d) => d !== null), today), [lanes, today]);
  const now = (diffDays(today, scale.from) + 0.5) * scale.px;

  // It opens with today a third of the way in. Later changes leave it where it was scrolled to.
  const opened = useRef(false);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || opened.current) return;
    opened.current = true;
    const names = el.querySelector<HTMLElement>(".tm-l")?.offsetWidth ?? 0;
    el.scrollLeft = now - (el.clientWidth - names) / 3;
  }, [now]);

  if (!lanes.length) return <p className="bempty">{narrowed ? "No ticket matches. Change or clear the filters." : "Nothing to show yet. Open tickets and epics are listed here."}</p>;

  const track = (t: TicketCard, color: string | null, done: number) => {
    const bar = barOf(t, scale);
    if (!bar) return t.status === "DONE" ? null : <button type="button" className="tm-set" style={{ left: now + 10 }} data-cell={`${t.id}:due`} aria-haspopup="dialog" aria-label={`Set a due date for ${refOf(t)}`} onClick={(e) => ask("due", [t.id], e.currentTarget)}>Set a due date</button>;
    const late = t.status !== "DONE" && !!t.dueDate && t.dueDate < today;
    const says = saysDates(t, today);
    return (
      // The name beside it is the link to tab to, and says the dates.
      <Link href={ticketHref(t)} tabIndex={-1} aria-hidden="true" title={`${t.title}: ${says}${late ? ", overdue" : ""}`} className={"tm-bar" + (bar.mark ? " mark" : "") + (late ? " late" : "")} style={{ left: bar.left, width: bar.width, ...(color ? { "--c": color } : {}) } as CSSProperties}>
        <i style={{ width: `${done}%` }} />{bar.width > ROOM && <span>{says}</span>}
      </Link>
    );
  };
  const width = scale.days * scale.px;

  return (
    <>
      <div ref={box} className="tm" role="region" aria-label="Timeline" tabIndex={0}>
        <div className="tm-in" style={{ "--w": `${width}px` } as CSSProperties}>
          <div className="tm-r tm-h">
            <div className="tm-l">Epics and tickets</div>
            <div className="tm-c" aria-hidden="true">{scale.ticks.map((t) => <span key={t.day} style={{ left: t.x }}>{t.label}</span>)}</div>
          </div>
          <div className="tm-lines" aria-hidden="true">{scale.ticks.map((t) => <i key={t.day} style={{ left: t.x }} />)}<i className="tm-now" style={{ left: now }} title="Today" /></div>
          {lanes.map((lane) => {
            const name = `timeline:${lane.id}`;
            const open = !shut.includes(name);
            const parts = lane.epic && partsOf(lane.epic, all);
            return (
              <section key={lane.id} aria-label={lane.name}>
                <div className="tm-r tm-e">
                  <div className="tm-l"><LaneHead group="epic" lane={lane} all={all} open={open} onToggle={() => onShut(open ? [...shut, name] : shut.filter((s) => s !== name))} /></div>
                  <div className="tm-c">{lane.epic && track(lane.epic, lane.epic.color, parts?.total ? (100 * parts.done) / parts.total : lane.epic.status === "DONE" ? 100 : 0)}</div>
                </div>
                {open && lane.tickets.map((t) => (
                  <div key={t.id} className="tm-r">
                    <div className="tm-l">
                      <StatusIcon status={t.status} /><TicketId ticket={t} />
                      <Link id={`title-${t.id}`} href={ticketHref(t)} title={t.title}>{t.title}<span className="pj-sr">{saysDates(t, today)}</span></Link>
                    </div>
                    <div className="tm-c">{track(t, lane.epic?.color ?? null, t.status === "DONE" ? 100 : t.steps ? (100 * t.steps.done) / t.steps.total : 0)}</div>
                  </div>
                ))}
              </section>
            );
          })}
        </div>
      </div>
      <FieldMenu asked={asked} all={all} today={today} onClose={close} onEdit={(which, what) => { const { changes, message } = bulkEdit(which, what); if (changes.length) onEdit(changes, message); }} />
    </>
  );
}

function saysDates({ startDate, dueDate }: TicketCard, today: string): string {
  if (startDate && dueDate && startDate !== dueDate) return `${dayName(startDate, today)} to ${dayName(dueDate, today)}`;
  return dueDate ? `Due ${dayName(dueDate, today)}` : startDate ? `Starts ${dayName(startDate, today)}` : "No dates";
}
