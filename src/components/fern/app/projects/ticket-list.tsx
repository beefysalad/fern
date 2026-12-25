"use client";

import Link from "next/link";
import { useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react";
import type { BoardSetup, SortKey } from "@/lib/fern/board-view";
import { above, bulkEdit, listGroups, nextSort, pickRange, type Edit } from "@/lib/fern/list-view";
import { dayName, dueTone, timeAgo } from "@/lib/fern/project-view";
import { openBlockers } from "@/lib/fern/ticket-view";
import { PRIORITIES, refOf, SIZES, STATUSES, TICKET_LIMITS, TYPES, type BulkChange, type ExactTicket, type TicketCard } from "@/lib/fern/tickets";
import { Icon } from "../../icon";
import { FIELD_LABELS, FieldMenu, useFieldMenu, type FieldName } from "./field-menu";
import { LaneHead } from "./lane-head";
import { TicketId } from "./ticket-bits";
import { ticketHref } from "./ticket-card";
import { EpicChip, LabelChip, PriorityIcon, SizeMark, StatusIcon, TypeIcon } from "./ticket-marks";
import "./ticket-list.css";

const HEADS: { by: SortKey; label: string }[] = [
  { by: "type", label: "Type" }, { by: "number", label: "Key" }, { by: "title", label: "Title" }, { by: "status", label: "Status" }, { by: "priority", label: "Priority" },
  { by: "size", label: "Size" }, { by: "parent", label: "Epic or parent" }, { by: "labels", label: "Labels" }, { by: "due", label: "Due" }, { by: "updated", label: "Updated" },
];
const BULK: { field: FieldName; label: string }[] = [
  { field: "status", label: "Status" }, { field: "priority", label: "Priority" }, { field: "type", label: "Type" }, { field: "size", label: "Size" },
  { field: "parent", label: "Epic" }, { field: "labels", label: "Labels" }, { field: "due", label: "Due" },
];
const nameIn = (options: { value: string; label: string }[], value: string | null) => options.find((o) => o.value === value)?.label ?? "None";

type Props = {
  tickets: TicketCard[]; all: TicketCard[]; setup: BoardSetup; narrowed: boolean; today: string;
  onChange: (part: Partial<BoardSetup>) => void;
  onEdit: (changes: BulkChange[], message: string) => void;
  onDelete: (tickets: ExactTicket[]) => Promise<boolean>;
  /** Resolves false when it was not saved, and has said why. */
  onTitle: (ticket: TicketCard, title: string) => Promise<boolean>;
};

/** Every ticket as a row whose cells are changed in place, one at a time or many together. */
export function TicketList({ tickets, all, setup, narrowed, today, onChange, onEdit, onDelete, onTitle }: Props) {
  const { listGroup: group, sort, shut } = setup;
  const [allDone, setAllDone] = useState(false);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [last, setLast] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const { asked, ask, close } = useFieldMenu();
  const { groups, hiddenDone } = useMemo(() => listGroups(tickets, all, { group, sort, allDone, narrowed }), [tickets, all, group, sort, allDone, narrowed]);
  const foldName = (id: string) => `list-${group}:${id}`;
  const isOpen = (id: string) => !group || !shut.includes(foldName(id));
  const rows = groups.flatMap((g) => (isOpen(g.id) ? g.tickets : []));
  // Only what is on screen: a filter or a folded group must not change tickets unseen.
  const chosen = rows.filter((t) => picked.has(t.id));
  const tooMany = chosen.length > TICKET_LIMITS.bulk;

  const edit = (which: TicketCard[], what: Edit) => {
    const { changes, message } = bulkEdit(which, what);
    if (changes.length) onEdit(changes, message);
  };
  const pick = (t: TicketCard, shift: boolean) => {
    setPicked(pickRange(rows.map((r) => r.id), new Set(chosen.map((r) => r.id)), t.id, last, shift));
    setLast(t.id);
  };
  const clear = () => { setPicked(new Set()); setLast(null); };

  const cell = (t: TicketCard, field: FieldName, says: string, content: ReactNode) => (
    <td className={`tl-${field}`}>
      <button
        type="button" className="tl-cell" data-cell={`${t.id}:${field}`} aria-haspopup="dialog" aria-expanded={asked?.field === field && asked.ids.length === 1 && asked.ids[0] === t.id}
        aria-label={`${FIELD_LABELS[field]} of ${refOf(t)}: ${says}`} title={says} onClick={(e: MouseEvent<HTMLButtonElement>) => ask(field, [t.id], e.currentTarget)}
      >
        {content}
      </button>
    </td>
  );

  const row = (t: TicketCard) => {
    const { epic, parent } = above(t, all);
    const blockers = t.status === "DONE" ? [] : openBlockers(t, all);
    const none = <span className="tl-none">None</span>;
    const due = t.dueDate && dayName(t.dueDate, today);
    const status = t.wontDo ? "Won't do" : nameIn(STATUSES, t.status);
    return (
      <tr key={t.id} className={(picked.has(t.id) ? "on" : "") + (t.wontDo ? " wont" : "")}>
        <td className="tl-pick">
          <label><input type="checkbox" checked={picked.has(t.id)} aria-label={`Select ${refOf(t)}`} onClick={(e) => pick(t, e.shiftKey)} onChange={() => {}} /></label>
        </td>
        {cell(t, "type", nameIn(TYPES, t.type), <TypeIcon type={t.type} />)}
        <td className="tl-number"><TicketId ticket={t} /></td>
        <td className="tl-title">
          {renaming === t.id ? <TitleInput ticket={t} onSave={onTitle} onClose={() => setRenaming(null)} /> : (
            <div>
              <Link href={ticketHref(t)} id={`title-${t.id}`} title={t.title}><span className="tl-ref">{refOf(t)} </span>{t.title}</Link>
              {blockers.length > 0 && <span className="tl-blocked" title={`Blocked by ${blockers.map((number) => refOf({ key: t.key, number })).join(", ")}`}>Blocked</span>}
              <button type="button" className="dm-dots tl-pen" aria-label={`Rename ${refOf(t)}`} title="Rename" onClick={() => setRenaming(t.id)}><Icon n="pen" /></button>
            </div>
          )}
        </td>
        {cell(t, "status", status, <><StatusIcon status={t.status} /><span className="tl-word">{status}</span></>)}
        {cell(t, "priority", nameIn(PRIORITIES, t.priority), <><PriorityIcon priority={t.priority} /><span className={"tl-word" + (t.priority ? "" : " tl-none")}>{nameIn(PRIORITIES, t.priority)}</span></>)}
        {cell(t, "size", nameIn(SIZES, t.size), t.size ? <SizeMark size={t.size} /> : <span className="tl-none">–</span>)}
        {cell(t, "parent", parent ? `${refOf(parent)} ${parent.title}` : epic?.title ?? "None", parent ? <span className="mk-label"><Icon n="sub" />{refOf(parent)}</span> : epic ? <EpicChip epic={epic} /> : none)}
        {cell(t, "labels", t.labels.join(", ") || "None", t.labels.length ? <><LabelChip label={t.labels[0]} />{t.labels.length > 1 && <span className="tl-more">+{t.labels.length - 1}</span>}</> : none)}
        {cell(t, "due", due || "None", due ? <span className={t.status === "DONE" ? "" : `mk-due ${dueTone(t.dueDate!, today)}`}>{due}</span> : none)}
        <td className="tl-updated"><time dateTime={t.updatedAt} title={new Date(t.updatedAt).toLocaleString()}>{timeAgo(t.updatedAt)}</time></td>
      </tr>
    );
  };

  if (!groups.some((g) => g.tickets.length || g.epic)) return <p className="bempty">{narrowed ? "No ticket matches. Change or clear the filters." : "No tickets yet. Epics are listed when you group by epic."}</p>;
  return (
    <div className="tl" onKeyDown={(e) => { if (e.key === "Escape" && !e.defaultPrevented && chosen.length && e.currentTarget.contains(e.target as Node)) clear(); }}>
      <table>
        <thead>
          <tr>
            <th className="tl-pick">
              <label>
                <input
                  type="checkbox" aria-label="Select all tickets shown" disabled={!rows.length} checked={rows.length > 0 && chosen.length === rows.length}
                  ref={(el) => { if (el) el.indeterminate = chosen.length > 0 && chosen.length < rows.length; }}
                  onChange={() => (chosen.length ? clear() : setPicked(new Set(rows.map((t) => t.id))))}
                />
              </label>
            </th>
            {HEADS.map(({ by, label }) => {
              const on = sort?.by === by;
              return (
                <th key={by} className={`tl-${by}`} aria-sort={on ? (sort.down ? "descending" : "ascending") : undefined}>
                  <button type="button" onClick={() => onChange({ sort: nextSort(sort, by) })}>{label}{on && <Icon n="chevr" style={{ transform: `rotate(${sort.down ? 90 : -90}deg)` }} />}</button>
                </th>
              );
            })}
          </tr>
        </thead>
        {groups.map((g) => (
          <tbody key={g.id}>
            {group && (
              <tr className="tl-head">
                {/* Not all columns: one that is hidden would still take its width. */}
                <th colSpan={4} scope="rowgroup">
                  <LaneHead group={group} lane={g} all={all} open={isOpen(g.id)} onToggle={() => onChange({ shut: isOpen(g.id) ? [...shut, foldName(g.id)] : shut.filter((s) => s !== foldName(g.id)) })} />
                </th>
              </tr>
            )}
            {isOpen(g.id) && g.tickets.map(row)}
          </tbody>
        ))}
      </table>
      {(hiddenDone > 0 || allDone) && (
        <button type="button" className="badd" aria-expanded={allDone} onClick={() => setAllDone(!allDone)}>{allDone ? "Show fewer finished tickets" : `Show ${hiddenDone} older finished ${hiddenDone === 1 ? "ticket" : "tickets"}`}</button>
      )}
      <div className="tl-dock">
        {chosen.length > 0 && (
          <div className="tl-bulk" role="toolbar" aria-label="Change the selected tickets">
            <b>{chosen.length} selected</b>
            {tooMany ? <span className="tl-many">Select up to {TICKET_LIMITS.bulk} to change them</span> : (
              <>
                {BULK.map(({ field, label }) => (
                  <button key={field} type="button" data-cell={`bulk:${field}`} aria-haspopup="dialog" onClick={(e) => ask(field, chosen.map((t) => t.id), e.currentTarget)}>{label}</button>
                ))}
                <button type="button" className="bad" onClick={() => { void onDelete(chosen); clear(); }}>Delete</button>
              </>
            )}
            <button type="button" className="dm-dots" aria-label="Clear the selection" title="Clear (Esc)" onClick={clear}><Icon n="x" /></button>
          </div>
        )}
      </div>
      <p className="pj-sr" role="status">{chosen.length ? `${chosen.length} selected` : ""}</p>
      <FieldMenu asked={asked} all={all} today={today} onEdit={edit} onClose={close} />
    </div>
  );
}

/** Enter or leaving it saves, Escape does not. It stays open when the title could not be saved. */
function TitleInput({ ticket, onSave, onClose }: { ticket: TicketCard; onSave: Props["onTitle"]; onClose: () => void }) {
  const [text, setText] = useState(ticket.title);
  const busy = useRef(false);
  const done = (focus: boolean) => {
    busy.current = true;
    onClose();
    if (focus) requestAnimationFrame(() => document.getElementById(`title-${ticket.id}`)?.focus());
  };
  const save = async (focus: boolean) => {
    if (busy.current) return;
    const title = text.trim();
    if (!title || title === ticket.title) return done(focus);
    busy.current = true;
    if (await onSave(ticket, title)) done(focus);
    else busy.current = false;
  };
  return (
    <input
      className="tl-in" value={text} maxLength={TICKET_LIMITS.title} aria-label={`Title of ${refOf(ticket)}`} autoFocus autoComplete="off"
      onChange={(e) => setText(e.target.value)} onBlur={() => void save(false)}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === "Enter") { e.preventDefault(); void save(true); }
        if (e.key === "Escape") { e.preventDefault(); done(true); }
      }}
    />
  );
}
