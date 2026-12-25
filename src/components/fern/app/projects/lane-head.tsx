"use client";

import Link from "next/link";
import type { ListGroup, Lane } from "@/lib/fern/board-view";
import { refOf, type TicketCard, type TicketStatus } from "@/lib/fern/tickets";
import { Icon } from "../../icon";
import { LaneMark } from "./card-menu";
import { ticketHref, type Around } from "./ticket-card";
import { StatusIcon } from "./ticket-marks";

/** How many of the tickets under it are done, leaving out those that will not be. */
export function partsOf(ticket: TicketCard, all: TicketCard[]): Around["parts"] {
  const under = all.filter((t) => t.parent === ticket.number && !t.wontDo);
  return { done: under.filter((t) => t.status === "DONE").length, total: under.length };
}

/** The heading of a group of tickets, which folds it. An epic's has its progress and a link. */
export function LaneHead({ group, lane, all, open, onToggle }: { group: ListGroup; lane: Lane; all: TicketCard[]; open: boolean; onToggle: () => void }) {
  const parts = lane.epic && partsOf(lane.epic, all);
  return (
    <div className="blane-h">
      <button type="button" aria-expanded={open} onClick={onToggle}>
        <Icon n="chevr" />
        {group === "status" ? <StatusIcon status={lane.id as TicketStatus} /> : <LaneMark group={group} lane={lane} />}
        <span className="dm-cut">{lane.name}</span><span className="bh-n">{lane.tickets.length}</span>
      </button>
      {parts && parts.total > 0 && <span className="tk-prog"><span className="tk-meter" aria-hidden="true"><i style={{ width: `${(100 * parts.done) / parts.total}%` }} /></span>{parts.done}/{parts.total} done</span>}
      {lane.epic && <Link className="dm-dots" href={ticketHref(lane.epic)} aria-label={`Open ${refOf(lane.epic)} ${lane.name}`} title="Open epic"><Icon n="out" /></Link>}
    </div>
  );
}
