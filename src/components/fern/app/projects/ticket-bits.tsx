// The small marks a ticket is drawn with on the board, the ticket page and Today.
import { PRIORITIES, refOf, TYPES, type TicketPriority, type TicketRef, type TicketType } from "@/lib/fern/tickets";
import "./ticket-bits.css";

const TYPE_CLASS: Record<TicketType, string> = { BUG: "tg bad", FEATURE: "tg acc", IDEA: "tg warn", CHORE: "tg", EPIC: "tg acc" };

export function TypeMark({ type }: { type: TicketType }) {
  return <span className={TYPE_CLASS[type]}>{TYPES.find((t) => t.value === type)!.label}</span>;
}

export function TicketId({ ticket }: { ticket: TicketRef }) {
  return <span className="pj-id">{refOf(ticket)}</span>;
}

export function PriorityMark({ priority }: { priority: TicketPriority | null }) {
  return priority ? <span className={priority === "URGENT" ? "tg bad" : "tg"}>{PRIORITIES.find((p) => p.value === priority)!.label}</span> : null;
}
