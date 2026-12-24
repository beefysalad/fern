"use client";

import Link from "next/link";
import { useState } from "react";
import { columnCards } from "@/lib/fern/ticket-view";
import { STATUSES, type TicketCard } from "@/lib/fern/tickets";
import { ShowAll, TicketChips, ticketHref } from "./ticket-board";
import { TicketId } from "./ticket-bits";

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
