// The tickets on Today: a group in the Focus card, and rows under Still open in the evening.
import Link from "next/link";
import { useId } from "react";
import { refOf, type TicketCard } from "@/lib/fern/tickets";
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
