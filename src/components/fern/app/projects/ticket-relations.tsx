"use client";

// The tickets around one ticket: those it is split into, or that are in its epic, and those it is linked to.
import Link from "next/link";
import { useId, useRef, useState, type ReactNode } from "react";
import { linkOptions } from "@/lib/fern/ticket-fields";
import { refOf, TICKET_LIMITS, type ExactProject, type TicketCard, type TicketDetail, type TicketInput, type TicketPatch } from "@/lib/fern/tickets";
import { Choice } from "../../fields";
import { Icon } from "../../icon";
import { PickList } from "./pick-list";
import { Progress } from "./progress";
import { StatusPill, type StatusTo } from "./status-choice";
import { PriorityMark, TicketId, TypeMark } from "./ticket-bits";

type Shared = {
  ticket: TicketDetail;
  /** Every ticket of the project. Empty until they are read. */
  tickets: TicketCard[];
  onMove: (ticket: TicketCard, to: StatusTo) => void;
};

function Line({ ticket: t, onMove, children }: { ticket: TicketCard; onMove: Shared["onMove"]; children?: ReactNode }) {
  return (
    <li className={"tk-line" + (t.status === "DONE" ? " done" : "")}>
      <TicketId ticket={t} />
      <Link href={`/projects/${t.key}/${t.number}`}>{t.title}</Link>
      <TypeMark type={t.type} />
      <PriorityMark priority={t.priority} />
      <StatusPill ariaLabel={`Status of ${refOf(t)}`} status={t.status} wontDo={t.wontDo} onChange={(to) => onMove(t, to)} />
      {children}
    </li>
  );
}

/** Nothing on a sub-ticket, which cannot be split further. */
export function SubTickets({ ticket, tickets, project, onMove, onAdd }: Shared & {
  project?: ExactProject; onAdd: (project: ExactProject, input: TicketInput) => Promise<{ ok: true } | { ok: false; message: string }>;
}) {
  const id = useId();
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLInputElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const isEpic = ticket.type === "EPIC";
  const kids = tickets.filter((t) => t.parent === ticket.number);
  const parent = tickets.find((t) => t.number === ticket.parent);
  const canAdd = !!project && (ticket.parent === null || parent?.type === "EPIC");
  if (!kids.length && !canAdd) return null;
  // Closed without being done, so it neither counts as done nor as still to do.
  // An epic also counts the sub-tickets of its tickets.
  const under = isEpic ? tickets.filter((t) => t.parent !== null && (t.parent === ticket.number || kids.some((kid) => kid.number === t.parent))) : kids;
  const counted = under.filter((t) => !t.wontDo);

  const add = async () => {
    if (busy || !project) return;
    if (!title.trim()) return setMessage("Give it a title first.");
    setBusy(true);
    setMessage("");
    const made = await onAdd(project, { title, parent: ticket.number, type: isEpic ? "FEATURE" : ticket.type });
    setBusy(false);
    if (!made.ok) return setMessage(made.message);
    setTitle("");
    box.current?.focus();
  };
  const stop = () => {
    setAdding(false);
    setMessage("");
    requestAnimationFrame(() => opener.current?.focus());
  };

  return (
    <section className="tk-sec" aria-labelledby={id}>
      <div className="tk-sec-h">
        <h2 id={id}>{isEpic ? "Tickets" : "Sub-tickets"}</h2>
        {counted.length > 0 && <Progress done={counted.filter((t) => t.status === "DONE").length} total={counted.length} unit="done" />}
        {canAdd && !adding && <button ref={opener} type="button" className="tk-quiet" onClick={() => { setAdding(true); requestAnimationFrame(() => box.current?.focus()); }}><Icon n="plus" />Add</button>}
      </div>
      {kids.length > 0 && <ul className="tk-lines">{kids.map((t) => <Line key={t.id} ticket={t} onMove={onMove} />)}</ul>}
      {!kids.length && !adding && <p className="tk-quiet-p">{isEpic ? "No tickets in this epic yet." : "Split this up if it is too big for one sitting."}</p>}
      {adding && (
        <form className="tk-inline" onSubmit={(e) => { e.preventDefault(); void add(); }}>
          <input
            ref={box} className="tk-in" aria-label={isEpic ? "Title of the new ticket" : "Title of the new sub-ticket"} placeholder="What needs doing?" autoComplete="off"
            maxLength={TICKET_LIMITS.title} value={title} aria-invalid={message ? true : undefined} aria-describedby={message ? `${id}-err` : undefined}
            onChange={(e) => { setTitle(e.target.value); setMessage(""); }} onKeyDown={(e) => { if (e.key === "Escape") stop(); }}
          />
          <button className="btn btn-a btn-sm" aria-busy={busy}>Add</button>
          <button type="button" className="btn btn-s btn-sm" onClick={stop}>Close</button>
        </form>
      )}
      {message && <p className="tk-err" id={`${id}-err`} role="alert">{message}</p>}
    </section>
  );
}

type Kind = "blockedBy" | "blocks" | "relatesTo";
const KINDS: { value: Kind; label: string }[] = [{ value: "blockedBy", label: "Blocked by" }, { value: "blocks", label: "Blocks" }, { value: "relatesTo", label: "Relates to" }];

export function LinkedTickets({ ticket, tickets, onMove, onPatch }: Shared & { onPatch: (ticket: TicketCard, patch: TicketPatch) => void }) {
  const id = useId();
  const [linking, setLinking] = useState(false);
  const [kind, setKind] = useState<Kind>("blockedBy");
  const numbers: Record<Kind, number[]> = {
    blockedBy: ticket.blockedBy,
    blocks: tickets.length ? tickets.filter((t) => t.blockedBy.includes(ticket.number)).map((t) => t.number) : ticket.blocks,
    relatesTo: ticket.relatesTo,
  };
  const find = (number: number) => tickets.find((t) => t.number === number);

  /** What it blocks is stored on the other ticket. */
  const change = (which: Kind, number: number, on: boolean) => {
    const next = (list: number[], one: number) => (on ? [...list, one] : list.filter((n) => n !== one));
    if (which !== "blocks") return onPatch(ticket, { [which]: next(ticket[which], number) });
    const other = find(number);
    if (other) onPatch(other, { blockedBy: next(other.blockedBy, ticket.number) });
  };

  const shown = KINDS.filter(({ value }) => numbers[value].length);
  return (
    <section className="tk-sec" aria-labelledby={id}>
      <div className="tk-sec-h">
        <h2 id={id}>Linked tickets</h2>
        <button type="button" className="tk-quiet" aria-expanded={linking} onClick={() => setLinking(!linking)}>{linking ? "Close" : <><Icon n="plus" />Link</>}</button>
      </div>
      {linking && (
        <div className="tk-inline">
          <Choice<Kind> ariaLabel="Kind of link" className="tk-kind" value={kind} options={KINDS} onChange={setKind} />
          <PickList<number>
            label={KINDS.find((k) => k.value === kind)!.label} trigger="Choose tickets" className="btn btn-s btn-sm" many value={numbers[kind]}
            options={linkOptions(tickets, ticket, numbers[kind])} empty="No other open tickets"
            onChange={(next) => {
              const added = next.find((n) => !numbers[kind].includes(n));
              const removed = numbers[kind].find((n) => !next.includes(n));
              if (added !== undefined) change(kind, added, true);
              else if (removed !== undefined) change(kind, removed, false);
            }}
          />
        </div>
      )}
      {shown.map(({ value, label }) => (
        <div key={value} role="group" aria-label={label}>
          <p className="tk-rel">{label}</p>
          <ul className="tk-lines">
            {numbers[value].map((number) => {
              const other = find(number);
              const name = refOf({ key: ticket.key, number });
              const remove = <button type="button" className="tk-go" aria-label={`Remove link to ${name}`} title="Remove link" onClick={() => change(value, number, false)}><Icon n="x" /></button>;
              return other
                ? <Line key={number} ticket={other} onMove={onMove}>{remove}</Line>
                : <li key={number} className="tk-line"><Link href={`/projects/${ticket.key}/${number}`}>{name}</Link>{value !== "blocks" && remove}</li>;
            })}
          </ul>
        </div>
      ))}
      {!shown.length && !linking && <p className="tk-quiet-p">Nothing linked.</p>}
    </section>
  );
}
