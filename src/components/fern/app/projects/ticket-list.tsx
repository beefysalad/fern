"use client";

import Link from "next/link";
import { useState } from "react";
import { columnCards } from "@/lib/fern/ticket-view";
import { prNumber, refOf, STATUSES, TICKET_LIMITS, type TicketCard } from "@/lib/fern/tickets";
import { PriorityMark, TicketId, TypeMark } from "./ticket-bits";
import { ticketHref } from "./ticket-card";

const dayLabel = (day: string) => new Date(day + "T12:00").toLocaleDateString(undefined, { month: "short", day: "numeric" });

function TicketChips({ ticket: t }: { ticket: TicketCard }) {
  const pr = t.prUrl ? prNumber(t.prUrl) : null;
  return (
    <div className="tmeta">
      <TypeMark type={t.type} />
      {t.wontDo && <span className="tg">Won&apos;t do</span>}
      {(t.priority === "URGENT" || t.priority === "HIGH") && <PriorityMark priority={t.priority} />}
      {t.steps && <span className="tg">{t.steps.done}/{t.steps.total} steps</span>}
      {pr !== null && <span className="tg">PR #{pr}</span>}
      {t.waitsOn.length > 0 && <span className="tg bad">Waits on {t.waitsOn.map((number) => refOf({ key: t.key, number })).join(", ")}</span>}
      {t.dueDate && <span className="tg">Due {dayLabel(t.dueDate)}</span>}
    </div>
  );
}

/** "Show all" under Done, once there is more than it shows at first. */
function ShowAll({ total, all, onToggle }: { total: number; all: boolean; onToggle: () => void }) {
  if (total <= TICKET_LIMITS.doneShown) return null;
  return (
    <button type="button" className="badd" aria-expanded={all} onClick={onToggle}>
      {all ? "Show fewer" : `Show all ${total}`}
    </button>
  );
}

/** The same tickets as the board, in the same order, one row each. */
export function TicketList({ tickets }: { tickets: TicketCard[] }) {
  const [allDone, setAllDone] = useState(false);
  if (!tickets.length) return <p className="bempty">No tickets match</p>;
  return (
    <div className="pj-list">
      {STATUSES.map(({ value: status, label }) => {
        const total = tickets.filter((t) => t.status === status).length;
        if (!total) return null;
        return (
          <section key={status} className={`pj-st-${status.toLowerCase()}`} aria-label={label}>
            <h2 className="bcol-h">
              <span className="bdot" />
              {label}
              <span className="bcount">{total}</span>
            </h2>
            <ul>
              {columnCards(tickets, status, allDone).map((t) => (
                <li key={t.id}>
                  <Link href={ticketHref(t)} className={"pj-row" + (status === "DONE" ? " done" : "")}>
                    <TicketId ticket={t} />
                    <span className="ttitle">{t.title}</span>
                    <TicketChips ticket={t} />
                  </Link>
                </li>
              ))}
            </ul>
            {status === "DONE" && <ShowAll total={total} all={allDone} onToggle={() => setAllDone(!allDone)} />}
          </section>
        );
      })}
    </div>
  );
}
