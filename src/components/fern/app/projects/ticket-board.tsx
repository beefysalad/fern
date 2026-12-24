"use client";

import Link from "next/link";
import { useLayoutEffect, useRef, useState, type CSSProperties, type DragEvent, type KeyboardEvent } from "react";
import { announcement, boardDrop, columnCards, keyboardMove, type Direction, type Move } from "@/lib/fern/ticket-view";
import { prNumber, refOf, STATUSES, TICKET_LIMITS, type Place, type TicketCard, type TicketStatus } from "@/lib/fern/tickets";
import { Icon, type IconName } from "../../icon";
import { PriorityMark, TicketId, TypeMark } from "./ticket-bits";
import "./board.css";

export const ticketHref = (t: TicketCard) => `/projects/${t.key}/${t.number}`;

const dayLabel = (day: string) => new Date(day + "T12:00").toLocaleDateString(undefined, { month: "short", day: "numeric" });

/** The chips under a title, on a card and in a list row. */
export function TicketChips({ ticket: t }: { ticket: TicketCard }) {
  const pr = t.prUrl ? prNumber(t.prUrl) : null;
  return (
    <div className="tmeta">
      <TypeMark type={t.type} />
      {t.priority === "HIGH" && <PriorityMark priority={t.priority} />}
      {t.steps && <span className="tg">{t.steps.done}/{t.steps.total} steps</span>}
      {pr !== null && <span className="tg">PR #{pr}</span>}
      {t.waitsOn !== null && <span className="tg bad">Waits on {refOf({ key: t.key, number: t.waitsOn })}</span>}
      {t.dueDate && <span className="tg">Due {dayLabel(t.dueDate)}</span>}
    </div>
  );
}

/** "Show all" under Done, once there is more than it shows at first. */
export function ShowAll({ total, all, onToggle }: { total: number; all: boolean; onToggle: () => void }) {
  if (total <= TICKET_LIMITS.doneShown) return null;
  return (
    <button type="button" className="badd" aria-expanded={all} onClick={onToggle}>
      {all ? "Show fewer" : `Show all ${total}`}
    </button>
  );
}

const ARROWS: Record<string, Direction> = { ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down" };

const BUTTONS: { direction: Direction; icon: IconName; style?: CSSProperties }[] = [
  { direction: "left", icon: "chevl" },
  { direction: "up", icon: "chevl", style: { transform: "rotate(90deg)" } },
  { direction: "down", icon: "chevr", style: { transform: "rotate(90deg)" } },
  { direction: "right", icon: "chevr" },
];

const labelOf = (status: TicketStatus) => STATUSES.find((s) => s.value === status)!.label;

function buttonLabel(direction: Direction, move: Move | null, status: TicketStatus): string {
  if (direction === "up" || direction === "down") return `Move ${direction}`;
  if (move) return `Move to ${labelOf(move.status)}`;
  return `No column to the ${direction} of ${labelOf(status)}`;
}

/** Where a card was before a move, to know when it has arrived and focus can follow it. */
const spot = (tickets: TicketCard[], id: string) => {
  const card = tickets.find((t) => t.id === id);
  if (!card) return "";
  const column = tickets.filter((t) => t.status === card.status);
  return `${card.status}:${column.indexOf(card)}`;
};

type Over = { status: TicketStatus; place: Place | null };

/** `tickets` are the visible ones, in column order. `onMove` resolves false when the move was not saved. */
export function TicketBoard({ tickets, onMove }: { tickets: TicketCard[]; onMove: (ticket: TicketCard, move: Move) => Promise<boolean> }) {
  const [dragId, setDragId] = useState<string | null>(null);
  const [over, setOver] = useState<Over | null>(null);
  const [allDone, setAllDone] = useState(false);
  const [said, setSaid] = useState("");
  const board = useRef<HTMLDivElement>(null);
  // A card that changes column is drawn anew, which drops keyboard focus.
  const follow = useRef<{ id: string; control: string; from: string } | null>(null);

  useLayoutEffect(() => {
    const wanted = follow.current;
    if (!wanted) return;
    const focused = document.activeElement;
    if (focused && focused !== document.body && !board.current?.contains(focused)) {
      follow.current = null;
      return;
    }
    const card = board.current?.querySelector(`[data-ticket="${CSS.escape(wanted.id)}"]`);
    (card?.querySelector<HTMLElement>(wanted.control) ?? card?.querySelector<HTMLElement>("a"))?.focus();
    if (spot(tickets, wanted.id) !== wanted.from) follow.current = null;
  }, [tickets]);

  const move = (ticket: TicketCard, to: Move, control?: string) => {
    if (control) follow.current = { id: ticket.id, control, from: spot(tickets, ticket.id) };
    setSaid(announcement(tickets, ticket.id, to));
    void onMove(ticket, to).then((saved) => {
      if (!saved) setSaid(`${refOf(ticket)} was not moved`);
    });
  };

  const step = (ticket: TicketCard, direction: Direction, control: string) => {
    const to = keyboardMove(tickets, ticket.id, direction);
    if (to) move(ticket, to, control);
  };

  const onKeyDown = (ticket: TicketCard) => (e: KeyboardEvent) => {
    const direction = ARROWS[e.key];
    if (!direction || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    step(ticket, direction, "a");
  };

  /** What a drop at this point would do; null when it would change nothing. */
  const landing = (e: DragEvent<HTMLElement>, status: TicketStatus, id: string): Over | null => {
    const moving = tickets.find((t) => t.id === id);
    if (!moving) return null;
    // Done is sorted by finish time, so a drop there only changes the status.
    if (status === "DONE") return moving.status === "DONE" ? null : { status, place: null };
    const cards = Array.from(e.currentTarget.querySelectorAll<HTMLElement>("[data-ticket]"), (el) => {
      const box = el.getBoundingClientRect();
      return { id: el.dataset.ticket!, middle: box.top + box.height / 2 };
    });
    const place = boardDrop(cards, e.clientY, id);
    return place === null ? null : { status, place };
  };

  const endDrag = () => {
    setDragId(null);
    setOver(null);
  };

  const lineFor = (id: string) => {
    const place = over?.place;
    if (!place || place === "top") return "";
    if ("before" in place) return place.before === id ? " pj-before" : "";
    return place.after === id ? " pj-after" : "";
  };

  return (
    <>
      <div ref={board} className="board pj-board">
        {STATUSES.map(({ value: status, label }) => {
          const total = tickets.filter((t) => t.status === status).length;
          const cards = columnCards(tickets, status, allDone);
          return (
            <section
              key={status}
              className={`bcol pj-st-${status.toLowerCase()}` + (over?.status === status ? " over" : "")}
              aria-label={label}
              onDragOver={(e) => {
                if (!dragId) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = "move";
                setOver(landing(e, status, dragId));
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver((o) => (o?.status === status ? null : o));
              }}
              onDrop={(e) => {
                e.preventDefault();
                const id = e.dataTransfer.getData("text/plain") || dragId;
                const target = id ? landing(e, status, id) : null;
                const ticket = tickets.find((t) => t.id === id);
                endDrag();
                if (target && ticket) move(ticket, target.place ? { status, place: target.place } : { status });
              }}
            >
              <h2 className="bcol-h">
                <span className="bdot" />
                {label}
                <span className="bcount">{total}</span>
              </h2>
              <div className="bcol-body">
                {cards.map((t) => (
                  <div
                    key={t.id}
                    data-ticket={t.id}
                    className={"bcard-wrap" + (dragId === t.id ? " dragging" : "") + lineFor(t.id)}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.effectAllowed = "move";
                      e.dataTransfer.setData("text/plain", t.id);
                      setDragId(t.id);
                    }}
                    onDragEnd={endDrag}
                  >
                    <div className={"bcard pj-card" + (status === "DONE" ? " done" : "")}>
                      <TicketId ticket={t} />
                      <Link
                        href={ticketHref(t)}
                        className="ttitle pj-link"
                        draggable={false}
                        aria-label={`${refOf(t)} ${t.title}`}
                        aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown"
                        onKeyDown={onKeyDown(t)}
                      >
                        {t.title}
                      </Link>
                      <TicketChips ticket={t} />
                      <div className="bc-move pj-move">
                        {BUTTONS.map(({ direction, icon, style }) => {
                          if (status === "DONE" && (direction === "up" || direction === "down")) return null;
                          const to = keyboardMove(tickets, t.id, direction);
                          const name = buttonLabel(direction, to, status);
                          return (
                            // Not `disabled`, which would drop focus when a card reaches an edge.
                            <button key={direction} type="button" data-move={direction} aria-label={`${name}: ${refOf(t)}`} title={name} aria-disabled={!to || undefined} onClick={() => step(t, direction, `[data-move="${direction}"]`)}>
                              <Icon n={icon} style={style} />
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                ))}
                {!total && <div className="bempty">{dragId ? "Drop here" : "Nothing here"}</div>}
              </div>
              {status === "DONE" && <ShowAll total={total} all={allDone} onToggle={() => setAllDone(!allDone)} />}
            </section>
          );
        })}
      </div>
      <p className="pj-sr" role="status">{said}</p>
    </>
  );
}
