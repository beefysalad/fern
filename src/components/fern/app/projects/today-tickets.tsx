// Tickets on Today: a group in the Focus card, rows under Still open in the evening, and the switch that puts one there.
import Link from "next/link";
import { useId } from "react";
import { refOf, type TicketCard, type TicketStatus } from "@/lib/fern/tickets";
import { TicketId } from "./ticket-bits";
import "./today-tickets.css";

type Props = { tickets: TicketCard[]; onDone: (ticket: TicketCard) => void };

function About({ ticket }: { ticket: TicketCard }) {
  return (
    <div className="td-bd">
      <TicketId ticket={ticket} />
      <Link href={`/projects/${ticket.key}/${ticket.number}`}><b>{ticket.title}</b></Link>
      {ticket.leftOff && <small>{ticket.leftOff}</small>}
    </div>
  );
}

export function TicketGroup({ tickets, onDone }: Props) {
  const id = useId();
  return (
    <div role="group" aria-labelledby={id}>
      <div className="td-grp" id={id}>Tickets · {tickets.length}</div>
      {tickets.map((t) => (
        <div className="td-line tdt" key={t.id}>
          <button type="button" className="td-ck" aria-label={`Mark ${refOf(t)} done`} onClick={() => onDone(t)} />
          <About ticket={t} />
        </div>
      ))}
    </div>
  );
}

export function OpenTicketRows({ tickets, onDone }: Props) {
  return tickets.map((t) => (
    <div className="td-line tdt" key={t.id}>
      <span className="td-ck" aria-hidden="true" />
      <About ticket={t} />
      <button type="button" className="btn btn-s btn-sm" aria-label={`Mark ${refOf(t)} done`} onClick={() => onDone(t)}>Done</button>
    </div>
  ));
}

/** A finished ticket is never on Today, so it has no switch. */
export function ShowOnToday({ status, on, onChange }: { status: TicketStatus; on: boolean; onChange: (on: boolean) => void }) {
  const id = useId();
  if (status === "DONE") return null;
  return (
    <div className="tk-today">
      <label htmlFor={id}>Show on Today</label>
      <button type="button" id={id} className={"rm-sw" + (on ? " on" : "")} role="switch" aria-checked={on} onClick={() => onChange(!on)}><i /></button>
    </div>
  );
}
