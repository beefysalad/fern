"use client";

import Link from "next/link";
import { useLayoutEffect, useRef, useState, type CSSProperties, type DragEvent, type KeyboardEvent } from "react";
import {
  announcement, boardDrop, columnCards, followAfterRender, followAfterSettle, keyboardMove, spot, type Direction, type Follow, type Move,
} from "@/lib/fern/ticket-view";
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

const cardEl = (board: HTMLElement | null, id: string) => board?.querySelector(`[data-ticket="${CSS.escape(id)}"]`);

function focusCard(board: HTMLElement | null, { id, control }: Follow) {
  const card = cardEl(board, id);
  (card?.querySelector<HTMLElement>(control) ?? card?.querySelector<HTMLElement>("a"))?.focus();
}

type Over = { status: TicketStatus; place: Place | null };

/** `tickets` are the visible ones, in column order. `onMove` resolves false when the move was not saved. */
export function TicketBoard({ tickets, onMove }: { tickets: TicketCard[]; onMove: (ticket: TicketCard, move: Move) => Promise<boolean> }) {
  const [dragId, setDragId] = useState<string | null>(null);
  const [over, setOver] = useState<Over | null>(null);
  const [allDone, setAllDone] = useState(false);
  const [said, setSaid] = useState("");
  const board = useRef<HTMLDivElement>(null);
  // A card that changes column is drawn anew, which drops keyboard focus.
  const follow = useRef<Follow | null>(null);
  const drawn = useRef(tickets);

  useLayoutEffect(() => {
    drawn.current = tickets;
    const wanted = follow.current;
    if (!wanted) return;
    const focused = document.activeElement;
    if (focused && focused !== document.body && !board.current?.contains(focused)) {
      follow.current = null;
      return;
    }
    focusCard(board.current, wanted);
    follow.current = followAfterRender(wanted, tickets);
  }, [tickets]);

  const move = (ticket: TicketCard, to: Move, control?: string) => {
    const mine = control ? { id: ticket.id, control, home: spot(tickets, ticket.id), failed: false } : null;
    if (mine) follow.current = mine;
    setSaid(announcement(tickets, ticket.id, to));
    void onMove(ticket, to).then((saved) => {
      if (!saved) setSaid(`${refOf(ticket)} was not moved`);
      // A later move has its own card to follow.
      if (!mine || (follow.current && follow.current !== mine)) return;
      follow.current = followAfterSettle(mine, drawn.current, saved);
      if (saved) return;
      // Focus is taken back only if it was not moved elsewhere in the meantime.
      const focused = document.activeElement;
      if (focused && focused !== document.body && !cardEl(board.current, mine.id)?.contains(focused)) follow.current = null;
      else focusCard(board.current, mine);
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
                    <div className={"bcard pj-ticket" + (status === "DONE" ? " done" : "")}>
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
                      <TicketChips ticket={t} />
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
