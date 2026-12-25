"use client";

import Link from "next/link";
import type { KeyboardEvent } from "react";
import type { CardField } from "@/lib/fern/board-view";
import { prNumber, refOf, type TicketCard } from "@/lib/fern/tickets";
import { Icon } from "../../icon";
import { TicketId } from "./ticket-bits";
import { DueMark, EpicChip, LabelChip, PriorityIcon, SizeMark, StepRing, TypeIcon } from "./ticket-marks";

export const ticketHref = (t: { key: string; number: number }) => `/projects/${t.key}/${t.number}`;

const LABELS_SHOWN = 2;

/** What a card shows of other tickets. */
export type Around = { epic: TicketCard | null; /** The ticket it is a part of, unless that is an epic. */ parent: TicketCard | null; blockers: number[]; parts: { done: number; total: number } };

export function BoardCard({ ticket: t, around: { epic, parent, blockers, parts }, hidden, today, peeked, onKeyDown, onPeek, menu }: {
  ticket: TicketCard; around: Around; hidden: CardField[]; today: string; peeked: boolean;
  onKeyDown: (e: KeyboardEvent) => void; onPeek: () => void; menu: React.ReactNode;
}) {
  const ref = refOf(t);
  const shows = (field: CardField) => !hidden.includes(field);
  const open = t.status !== "DONE";
  const labels = shows("labels") ? t.labels : [];
  const chips = (shows("epic") && epic) || labels.length > 0;
  const pr = shows("links") && t.prUrl ? prNumber(t.prUrl) : null;
  const notes = shows("links") ? t.noteCount : 0;
  const due = shows("due") && open ? t.dueDate : null;
  const progress = shows("progress");
  const foot = due || (progress && (parts.total > 0 || t.steps)) || pr !== null || notes > 0;
  return (
    <article className={"bc" + (open ? "" : " done") + (t.wontDo ? " wont" : "") + (peeked ? " peeked" : "")}>
      <div className="bc-h">
        <TypeIcon type={t.type} />
        <TicketId ticket={t} />
        {parent && <span className="bc-part" title={`Part of ${parent.title}`}><Icon n="sub" />{refOf(parent)}</span>}
        <span className="bc-end">
          {t.showOnToday && open && <span className="bc-sun" role="img" aria-label="On Today" title="On Today"><Icon n="sun" /></span>}
          {t.wontDo && <span className="tg">Won&apos;t do</span>}
          {t.size && <SizeMark size={t.size} />}
          {t.priority && <PriorityIcon priority={t.priority} />}
        </span>
      </div>
      <Link href={ticketHref(t)} className="bc-link" draggable={false} aria-label={`${ref} ${t.title}`} aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown Space M" onKeyDown={onKeyDown}>{t.title}</Link>
      <div className="bc-acts">
        <button type="button" className="dm-dots bc-eye" aria-label={`Quick view of ${ref}`} title="Quick view (Space)" aria-pressed={peeked} onClick={onPeek}><Icon n="eye" /></button>
        {menu}
      </div>
      {shows("leftOff") && t.status === "DOING" && t.leftOff && <p className="bc-left">{t.leftOff}</p>}
      {chips && (
        <div className="bc-chips">
          {shows("epic") && epic && <EpicChip epic={epic} />}
          {labels.slice(0, LABELS_SHOWN).map((label) => <LabelChip key={label} label={label} />)}
          {labels.length > LABELS_SHOWN && <span className="mk-label" title={labels.slice(LABELS_SHOWN).join(", ")}>+{labels.length - LABELS_SHOWN}</span>}
        </div>
      )}
      {open && blockers.length > 0 && <p className="bc-block"><Icon n="stop" />Blocked by {blockers.map((number) => refOf({ key: t.key, number })).join(", ")}</p>}
      {foot && (
        <div className="bc-f">
          {due && <DueMark day={due} today={today} />}
          {progress && parts.total > 0 && <span title={`${parts.done} of ${parts.total} sub-tickets done`}><Icon n="sub" />{parts.done}/{parts.total}</span>}
          {progress && t.steps && <span title={`${t.steps.done} of ${t.steps.total} steps done`}><StepRing {...t.steps} />{t.steps.done}/{t.steps.total}</span>}
          {pr !== null && <span title="Pull request"><Icon n="pull" />#{pr}</span>}
          {notes > 0 && <span title={notes === 1 ? "1 note" : `${notes} notes`}><Icon n="note" />{notes}</span>}
        </div>
      )}
    </article>
  );
}
