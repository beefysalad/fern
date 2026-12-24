// What the board and list show, and what a drop, a key or a button press means there.
import { dropPlace, stepPlace } from "./ticket-drop";
import { placeCard, refOf, sortColumn, STATUSES, TICKET_LIMITS, TYPES, type Place, type TicketCard, type TicketStatus, type TicketType } from "./tickets";

const PREFIX = new RegExp(`^(${TYPES.map((t) => t.value).join("|")})\\s*:`, "i");

/** One line of quick add: "bug: …" picks the type, otherwise it is an idea. Null without a title. */
export function quickAdd(text: string): { type: TicketType; title: string } | null {
  const line = text.trim();
  const match = PREFIX.exec(line);
  const title = match ? line.slice(match[0].length).trim() : line;
  return title ? { type: match ? (match[1].toUpperCase() as TicketType) : "IDEA", title } : null;
}

export function matchesTicket(ticket: TicketCard, query: string): boolean {
  const q = query.trim().toLowerCase();
  return !q || [refOf(ticket), ticket.title, ticket.branch ?? "", ...ticket.labels].some((text) => text.toLowerCase().includes(q));
}

/** What the server found, and the search it was asked for. */
export type Found = { query: string; tickets: TicketCard[] };

/**
 * The board's tickets that pass the filter and search. The server also searches descriptions: its results count only
 * for the query still in the box, and a ticket already on the board is shown from the board.
 */
export function visibleTickets(tickets: TicketCard[], { type, query, found }: { type: TicketType | null; query: string; found: Found | null }): TicketCard[] {
  const server = found?.query === query.trim() ? found.tickets : [];
  const serverIds = new Set(server.map((t) => t.id));
  const onBoard = new Set(tickets.map((t) => t.id));
  return [...tickets.filter((t) => serverIds.has(t.id) || matchesTicket(t, query)), ...server.filter((t) => !onBoard.has(t.id))]
    .filter((t) => !type || t.type === type);
}

export function columnCards(tickets: TicketCard[], status: TicketStatus, showAll: boolean): TicketCard[] {
  const column = sortColumn(tickets, status);
  return status === "DONE" && !showAll ? column.slice(0, TICKET_LIMITS.doneShown) : column;
}

/**
 * Where a drop on a column goes, or null when the card is already in it and the visible order would stay the same.
 * Sending that would move it past cards a filter hides.
 */
export function boardDrop(visible: { id: string; middle: number }[], y: number, movingId: string): Place | null {
  const place = dropPlace(visible, y, movingId);
  const ids = visible.map((c) => c.id);
  if (!ids.includes(movingId)) return place;
  const next = ids.filter((id) => id !== movingId);
  const at = place === "top" ? 0 : "before" in place ? next.indexOf(place.before) : next.indexOf(place.after) + 1;
  next.splice(at, 0, movingId);
  return next.join() === ids.join() ? null : place;
}

export type Direction = "left" | "right" | "up" | "down";
export type Move = { status: TicketStatus; place?: Place };

/** An arrow key or move button, among the visible tickets. Null when there is nowhere to go. */
export function keyboardMove(visible: TicketCard[], id: string, direction: Direction): Move | null {
  const card = visible.find((c) => c.id === id);
  if (!card) return null;
  if (direction === "left" || direction === "right") {
    const to = STATUSES[STATUSES.findIndex((s) => s.value === card.status) + (direction === "left" ? -1 : 1)];
    return to ? { status: to.value } : null;
  }
  // Done is sorted by finish time, so it has no order to change.
  if (card.status === "DONE") return null;
  const place = stepPlace(sortColumn(visible, card.status).map((c) => c.id), id, direction);
  return place ? { status: card.status, place } : null;
}

/** Said aloud after a move: "FERN-12 moved to Doing, 2 of 4". */
export function announcement(visible: TicketCard[], id: string, { status, place }: Move): string {
  const column = sortColumn(placeCard(visible, id, status, place ?? "top"), status);
  const at = column.findIndex((c) => c.id === id);
  if (at < 0) return "";
  return `${refOf(column[at])} moved to ${STATUSES.find((s) => s.value === status)!.label}, ${at + 1} of ${column.length}`;
}
