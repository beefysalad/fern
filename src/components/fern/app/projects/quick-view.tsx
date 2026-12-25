"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef } from "react";
import { refsFor } from "@/lib/fern/ticket-refs";
import { refOf, type ProjectView, type TicketCard, type TicketDetail } from "@/lib/fern/tickets";
import { Icon } from "../../icon";
import { useTicket } from "../../hooks/tickets";
import { MarkdownPreview } from "./markdown-preview";
import { TicketId } from "./ticket-bits";
import { ticketHref } from "./ticket-card";
import { TicketFields } from "./ticket-fields";
import { TypeIcon } from "./ticket-marks";
import "./ticket.css";

type Props = { card: TicketCard; tickets: TicketCard[]; projects: ProjectView[]; onClose: () => void };

/** A ticket beside the board: its fields to change, its text to read. */
export function QuickView({ card, tickets, projects, onClose }: Props) {
  const { ticket: read, error, missing, move, patch } = useTicket(card);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, []);
  // The code of a deleted ticket can be used again.
  const ticket = read?.id === card.id ? read : null;
  return (
    <aside
      className="qv tk" aria-label={`Quick view of ${refOf(card)}`}
      onKeyDown={(e) => {
        // A menu of this panel closes first; it is drawn elsewhere on the page.
        if (e.key === "Escape" && !e.defaultPrevented && e.currentTarget.contains(e.target as Node)) onClose();
      }}
    >
      <div className="qv-h">
        <TypeIcon type={card.type} color={card.color} /><TicketId ticket={card} />
        <Link className="btn btn-s btn-sm" href={ticketHref(card)}>Open ticket</Link>
        <button type="button" className="dm-dots" aria-label="Close quick view" title="Close (Esc)" onClick={onClose}><Icon n="x" /></button>
      </div>
      <div className="qv-b">
        <h2 ref={heading} tabIndex={-1}>{card.title}</h2>
        {ticket ? (
          <>
            <TicketFields
              brief self={ticket} status={ticket.status} wontDo={ticket.wontDo} type={ticket.type} color={ticket.color} values={ticket}
              showOnToday={ticket.showOnToday} tickets={tickets} pages={[]}
              onStatus={(to) => void move(ticket, to)} onToday={(on) => void patch(ticket, { showOnToday: on })} onPatch={(fields) => patch(ticket, fields)}
            />
            {ticket.leftOff && <div className="tk-left"><p className="qv-lab"><Icon n="bookmark" />Where I left off</p><p>{ticket.leftOff}</p></div>}
            <Text ticket={ticket} tickets={tickets} projects={projects} />
          </>
        ) : <p className="tk-none" role="status">{missing ? "This ticket is no longer here." : error ? "Could not load the ticket. Check your connection." : "Loading…"}</p>}
      </div>
    </aside>
  );
}

function Text({ ticket, tickets, projects }: { ticket: TicketDetail; tickets: TicketCard[]; projects: ProjectView[] }) {
  const repo = projects.find((p) => p.key === ticket.key)?.repoUrl ?? null;
  const refs = useMemo(() => refsFor(projects, repo, tickets, ticket.issueUrl), [projects, repo, tickets, ticket.issueUrl]);
  return ticket.description.trim() ? <MarkdownPreview source={ticket.description} refs={refs} /> : <p className="tk-none">No description</p>;
}
