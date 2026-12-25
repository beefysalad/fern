"use client";

import Link from "next/link";
import { useLayoutEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent } from "react";
import { epicOf, laneFields, laneMove, lanesOf, type CardField, type Group, type Lane } from "@/lib/fern/board-view";
import {
  announcement, boardDrop, columnCards, followAfterRender, followAfterSettle, keyboardMove, openBlockers, spot, type Direction, type Follow, type Move,
} from "@/lib/fern/ticket-view";
import { refOf, STATUSES, TICKET_LIMITS, type LaneFields, type Place, type TicketCard, type TicketInput, type TicketPatch, type TicketStatus } from "@/lib/fern/tickets";
import { Icon } from "../../icon";
import { useFern } from "../../store";
import { CardMenu, LaneMark } from "./card-menu";
import { Compose } from "./compose";
import { BoardCard, ticketHref, type Around } from "./ticket-card";
import { StatusIcon } from "./ticket-marks";
import "./board.css";

const ARROWS: Record<string, Direction> = { ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down" };
const EMPTY: Record<TicketStatus, string> = { BACKLOG: "Ideas and later work go here", NEXT: "Nothing lined up", DOING: "Nothing in progress", DONE: "Nothing finished yet" };
const DOTS = ".bc-acts .dm-dots:not(.bc-eye)";
const labelOf = (status: TicketStatus) => STATUSES.find((s) => s.value === status)!.label;

const cardEl = (board: HTMLElement | null, id: string) => board?.querySelector(`[data-ticket="${CSS.escape(id)}"]`);

function focusCard(board: HTMLElement | null, { id, control }: Follow) {
  const card = cardEl(board, id);
  (card?.querySelector<HTMLElement>(control) ?? card?.querySelector<HTMLElement>("a"))?.focus();
}

/** One column of one lane. */
type Cell = { status: TicketStatus; lane: string };
type Over = Cell & { place: Place | null };
const same = (a: Cell | null, b: Cell) => a?.status === b.status && a.lane === b.lane;

type Props = {
  /** The visible ones, in column order. */
  tickets: TicketCard[];
  /** Every ticket of the project, epics too. */
  all: TicketCard[];
  group: Group; hidden: CardField[]; shut: string[]; today: string;
  /** A search or filter is on. */
  narrowed: boolean;
  /** The ticket in quick view. */
  peek: string | null;
  /** Where a ticket is being typed. */
  composing: Cell | null;
  onCompose: (cell: Cell | null) => void;
  onPeek: (ticket: TicketCard | null) => void;
  onShut: (shut: string[]) => void;
  /** Resolves false when the move was not saved. */
  onMove: (ticket: TicketCard, move: Move & { wontDo?: boolean }) => Promise<boolean>;
  onPatch: (ticket: TicketCard, patch: TicketPatch) => void;
  /** Resolves with the sentence that says why it was not added. */
  onAdd: (input: TicketInput) => Promise<string | null>;
};

export function TicketBoard({ tickets, all, group, hidden, shut, today, narrowed, peek, composing, onCompose, onPeek, onShut, onMove, onPatch, onAdd }: Props) {
  const { toast } = useFern();
  const [dragId, setDragId] = useState<string | null>(null);
  const [over, setOver] = useState<Over | null>(null);
  const [allDone, setAllDone] = useState(false);
  const [menu, setMenu] = useState<string | null>(null);
  const [said, setSaid] = useState("");
  const board = useRef<HTMLDivElement>(null);
  // A card that changes column is drawn anew, which drops keyboard focus.
  const follow = useRef<Follow | null>(null);
  const drawn = useRef(tickets);
  const lanes = useMemo(() => lanesOf(group, tickets, all, narrowed), [group, tickets, all, narrowed]);
  const around = useMemo(() => new Map(tickets.map((t): [string, Around] => {
    const parent = t.parent === null ? undefined : all.find((o) => o.number === t.parent);
    return [t.id, { epic: epicOf(t, all), parent: parent && parent.type !== "EPIC" ? parent : null, blockers: openBlockers(t, all), parts: partsOf(t, all) }];
  })), [tickets, all]);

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

  const move = (ticket: TicketCard, to: Move & { wontDo?: boolean }, { control, lane }: { control?: string; lane?: Lane } = {}) => {
    const mine = control ? { id: ticket.id, control, home: spot(tickets, ticket.id), failed: false } : null;
    if (mine) follow.current = mine;
    setSaid(to.fields && lane ? `${refOf(ticket)} moved to ${labelOf(to.status)}, ${lane.name}` : announcement(tickets, ticket.id, to));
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

  /** To another lane, unless the ticket has to stay with the one it is a part of. */
  const toLane = (ticket: TicketCard, lane: Lane, to: Move, control?: string) => {
    const change = laneMove(ticket, lane.id, group, all);
    if ("refused" in change) return toast(change.refused);
    move(ticket, change.fields ? { ...to, fields: change.fields } : to, { control, lane });
  };

  const onKeyDown = (ticket: TicketCard, lane: Lane) => (e: KeyboardEvent) => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (e.key === "Escape" && peek) return onPeek(null);
    if (e.key === " ") {
      e.preventDefault();
      return onPeek(ticket);
    }
    if (e.key.toLowerCase() === "m") {
      e.preventDefault();
      return setMenu(ticket.id);
    }
    const direction = ARROWS[e.key];
    if (!direction) return;
    e.preventDefault();
    const to = keyboardMove(lane.tickets, ticket.id, direction);
    if (to) move(ticket, to, { control: "a" });
  };

  /** What a drop at this point would do; null when it would change nothing. */
  const landing = (e: DragEvent<HTMLElement>, cell: Cell, id: string): Over | null => {
    const moving = tickets.find((t) => t.id === id);
    if (!moving) return null;
    const change = laneMove(moving, cell.lane, group, all);
    const stays = !("refused" in change) && !change.fields;
    // Done is sorted by finish time, so a drop there only changes the status.
    if (cell.status === "DONE") return moving.status === "DONE" && stays ? null : { ...cell, place: null };
    const cards = Array.from(e.currentTarget.querySelectorAll<HTMLElement>("[data-ticket]"), (el) => {
      const box = el.getBoundingClientRect();
      return { id: el.dataset.ticket!, middle: box.top + box.height / 2 };
    });
    // Nothing in this cell to go beside, so it keeps its place in the column.
    if (!cards.length && moving.status === cell.status) return { ...cell, place: null };
    const place = boardDrop(cards, e.clientY, id);
    return place === null ? null : { ...cell, place };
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

  /** From a card's menu. Focus goes back to the card before the menu closes, to be followed to where the card goes. */
  const fromMenu = (ticket: TicketCard, lane: Lane, to: Move & { wontDo?: boolean }) => {
    cardEl(board.current, ticket.id)?.querySelector<HTMLElement>(DOTS)?.focus();
    setMenu(null);
    if (lane.tickets.includes(ticket)) move(ticket, to, { control: DOTS });
    else toLane(ticket, lane, to, DOTS);
  };

  const head = (status: TicketStatus, label: string) => {
    const total = tickets.filter((t) => t.status === status).length;
    const many = status === "DOING" && total > TICKET_LIMITS.doingNudge;
    return (
      <div className="bh">
        <StatusIcon status={status} />
        <h2>{label}</h2>
        <span className={"bh-n" + (many ? " warn" : "")} title={many ? "Finish one or move it back before starting another" : undefined}>{total}</span>
        {!group && <button type="button" className="dm-dots" aria-label={`Add a ticket to ${label}`} title="Add ticket" onClick={() => onCompose({ status, lane: "" })}><Icon n="plus" /></button>}
      </div>
    );
  };

  const cards = (status: TicketStatus, lane: Lane) => {
    const cell: Cell = { status, lane: lane.id };
    const total = lane.tickets.filter((t) => t.status === status).length;
    const fields: LaneFields = laneFields(group, lane.id);
    const typing = same(composing, cell);
    return (
      <>
        <div className="bl" onScroll={menu ? () => setMenu(null) : undefined}>
          {typing && (
            <Compose
              column={labelOf(status)} type={fields.type} onClose={() => onCompose(null)}
              onAdd={async ({ title, type }) => onAdd({ ...fields, title, type, status })}
            />
          )}
          {columnCards(lane.tickets, status, allDone).map((t) => (
            <div
              key={t.id} data-ticket={t.id} className={"bcw" + (dragId === t.id ? " dragging" : "") + lineFor(t.id)} draggable
              onDragStart={(e) => {
                e.dataTransfer.effectAllowed = "move";
                e.dataTransfer.setData("text/plain", t.id);
                setDragId(t.id);
              }}
              onDragEnd={endDrag}
            >
              <BoardCard
                ticket={t} around={around.get(t.id)!} hidden={group === "epic" ? [...hidden, "epic"] : hidden} today={today} peeked={peek === t.id}
                onKeyDown={onKeyDown(t, lane)} onPeek={() => onPeek(peek === t.id ? null : t)}
                menu={
                  <CardMenu
                    ticket={t} lane={lane} lanes={lanes} group={group} open={menu === t.id} onOpen={(open) => setMenu(open ? t.id : null)}
                    onMove={(to, other) => fromMenu(t, other ?? lane, to)} onPeek={() => onPeek(t)} onPatch={(patch) => onPatch(t, patch)}
                  />
                }
              />
            </div>
          ))}
          {!total && !typing && !group && <p className="bnone">{dragId ? "Drop here" : narrowed ? "No match" : EMPTY[status]}</p>}
          {status === "DONE" && total > TICKET_LIMITS.doneShown && (
            <button type="button" className="badd" aria-expanded={allDone} onClick={() => setAllDone(!allDone)}>{allDone ? "Show fewer" : `Show all ${total}`}</button>
          )}
        </div>
        {status !== "DONE" && !typing && (
          <button type="button" className="badd bl-add" aria-label={`Add a ticket to ${labelOf(status)}${lane.name && `, ${lane.name}`}`} onClick={() => onCompose(cell)}><Icon n="plus" />Add ticket</button>
        )}
      </>
    );
  };

  const drop = (cell: Cell, lane: Lane) => ({
    onDragOver: (e: DragEvent<HTMLElement>) => {
      if (!dragId) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      setOver(landing(e, cell, dragId));
    },
    onDragLeave: (e: DragEvent<HTMLElement>) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver((o) => (same(o, cell) ? null : o));
    },
    onDrop: (e: DragEvent<HTMLElement>) => {
      e.preventDefault();
      const id = e.dataTransfer.getData("text/plain") || dragId;
      const target = id ? landing(e, cell, id) : null;
      const ticket = tickets.find((t) => t.id === id);
      endDrag();
      if (target && ticket) toLane(ticket, lane, target.place ? { status: cell.status, place: target.place } : { status: cell.status });
    },
  });
  const cellClass = (cell: Cell) => "bcell" + (same(over, cell) ? " over" : "");
  const jump = (at: number) => board.current?.querySelectorAll(".bcell")[at]?.scrollIntoView({ inline: "start", block: "nearest", behavior: "smooth" });

  return (
    <>
      {!group && (
        <div className="bjump" role="group" aria-label="Go to column">
          {STATUSES.map(({ value, label }, at) => <button key={value} type="button" onClick={() => jump(at)}><StatusIcon status={value} />{label}</button>)}
        </div>
      )}
      <div ref={board} className={"pb" + (group ? " lanes" : " flat")}>
        {!group ? (
          <div className="bcols">
            {STATUSES.map(({ value: status, label }) => {
              const cell = { status, lane: "" };
              return <section key={status} className={cellClass(cell)} aria-label={label} {...drop(cell, lanes[0])}>{head(status, label)}{cards(status, lanes[0])}</section>;
            })}
          </div>
        ) : (
          <>
            <div className="bcols bheads">{STATUSES.map(({ value, label }) => <div key={value}>{head(value, label)}</div>)}</div>
            {lanes.map((lane) => {
              const name = `${group}:${lane.id}`;
              const open = !shut.includes(name);
              const parts = lane.epic && partsOf(lane.epic, all);
              return (
                <section key={lane.id} className="blane" aria-label={lane.name}>
                  <div className="blane-h">
                    <button type="button" aria-expanded={open} onClick={() => onShut(open ? [...shut, name] : shut.filter((s) => s !== name))}>
                      <Icon n="chevr" /><LaneMark group={group} lane={lane} /><span className="dm-cut">{lane.name}</span><span className="bh-n">{lane.tickets.length}</span>
                    </button>
                    {parts && parts.total > 0 && <span className="tk-prog"><span className="tk-meter" aria-hidden="true"><i style={{ width: `${(100 * parts.done) / parts.total}%` }} /></span>{parts.done}/{parts.total} done</span>}
                    {lane.epic && <Link className="dm-dots" href={ticketHref(lane.epic)} aria-label={`Open ${refOf(lane.epic)} ${lane.name}`} title="Open epic"><Icon n="out" /></Link>}
                  </div>
                  {open && (
                    <div className="bcols">
                      {STATUSES.map(({ value: status, label }) => {
                        const cell = { status, lane: lane.id };
                        return <div key={status} role="group" aria-label={`${label}, ${lane.name}`} className={cellClass(cell)} {...drop(cell, lane)}>{cards(status, lane)}</div>;
                      })}
                    </div>
                  )}
                </section>
              );
            })}
            {!lanes.length && <p className="bnone">No ticket matches. Change or clear the filters.</p>}
          </>
        )}
      </div>
      <p className="pj-sr" role="status">{said}</p>
    </>
  );
}

/** How many of the tickets under it are done, leaving out those that will not be. */
function partsOf(ticket: TicketCard, all: TicketCard[]): Around["parts"] {
  const under = all.filter((t) => t.parent === ticket.number && !t.wontDo);
  return { done: under.filter((t) => t.status === "DONE").length, total: under.length };
}
