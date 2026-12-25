"use client";

import Link from "next/link";
import { useMemo, useState, type MouseEvent, type ReactNode } from "react";
import { IMPORT_LIMIT, issueId, type IssueRow } from "@/lib/fern/github-issues";
import { choose, findIssues, issueCard, toImport, type Choices, type Show } from "@/lib/fern/issue-choices";
import { todayIn } from "@/lib/fern/dates";
import { pickRange, type Edit } from "@/lib/fern/list-view";
import { dayName } from "@/lib/fern/project-view";
import { PRIORITIES, refOf, STATUSES, TYPES, type TicketCard } from "@/lib/fern/tickets";
import type { ImportInput } from "@/server/github-import";
import { Icon } from "../../icon";
import { useFern } from "../../store";
import { FIELD_LABELS, FieldMenu, useFieldMenu, type FieldName } from "./field-menu";
import { ticketHref } from "./ticket-card";
import { LabelChip, PriorityIcon, StatusIcon, TypeIcon } from "./ticket-marks";
import "./ticket-bits.css";
import "./ticket-list.css";

const PAGE = 100;
const SHOWS: { value: Show; label: string }[] = [{ value: "open", label: "Open" }, { value: "closed", label: "Closed" }, { value: "all", label: "All" }];
const HEADS: { field: string; label: string }[] = [
  { field: "type", label: "Type" }, { field: "number", label: "Issue" }, { field: "title", label: "Title" }, { field: "status", label: "Status" },
  { field: "priority", label: "Priority" }, { field: "labels", label: "Labels" }, { field: "updated", label: "Created" },
];
const BULK: { field: FieldName; label: string }[] = [{ field: "status", label: "Status" }, { field: "priority", label: "Priority" }, { field: "type", label: "Type" }, { field: "labels", label: "Labels" }];
const nameIn = (options: { value: string; label: string }[], value: string | null) => options.find((o) => o.value === value)?.label ?? "None";

/** The issues of a repository, drawn as the tickets they would become. What is ticked stays ticked while you search. */
export function IssuePicker({ repo, issues, more, there, busy, onImport }: {
  repo: string; issues: IssueRow[]; more: boolean; /** The project's tickets. */ there: TicketCard[]; busy: boolean;
  onImport: (choices: Pick<ImportInput, "issues" | "comments" | "keepPrefix">) => void;
}) {
  const { toast } = useFern();
  const [show, setShow] = useState<Show>("open");
  const [query, setQuery] = useState("");
  const [shown, setShown] = useState(PAGE);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [last, setLast] = useState<string | null>(null);
  const [choices, setChoices] = useState<Choices>({});
  const [comments, setComments] = useState(true);
  const [keepPrefix, setKeepPrefix] = useState(false);
  const { asked, ask, close } = useFieldMenu();
  const today = todayIn(Intl.DateTimeFormat().resolvedOptions().timeZone);

  const cards = useMemo(() => new Map(issues.map((i) => [i.number, issueCard(i, keepPrefix, choices[i.number])])), [issues, keepPrefix, choices]);
  const known = useMemo(() => new Map(there.flatMap((t) => { const id = issueId(t.issueUrl); return id ? [[id, t] as const] : []; })), [there]);
  const ticketOf = (i: IssueRow) => known.get(`${repo.toLowerCase()}#${i.number}`);
  const free = (i: IssueRow) => !i.tooLong && !ticketOf(i);

  const found = findIssues(issues, show, query);
  const rows = found.slice(0, shown);
  const open = rows.filter(free);
  const chosen = issues.filter((i) => picked.has(String(i.number)) && free(i)).map((i) => cards.get(i.number)!);
  const unseen = chosen.filter((c) => !rows.some((r) => r.number === c.number)).length;
  const tooMany = chosen.length > IMPORT_LIMIT;
  const allOn = open.length > 0 && open.every((i) => picked.has(String(i.number)));

  const edit = (tickets: TicketCard[], what: Edit) => {
    const next = choose(choices, tickets, what);
    if (next.message) toast(next.message);
    else setChoices(next.choices);
  };
  const pick = (id: string, shift: boolean) => {
    setPicked(pickRange(open.map((i) => String(i.number)), picked, id, last, shift));
    setLast(id);
  };
  const pickAll = () => {
    const next = new Set(picked);
    for (const { number } of open) if (allOn) next.delete(String(number)); else next.add(String(number));
    setPicked(next);
  };
  const clear = () => { setPicked(new Set()); setLast(null); };
  const look = (change: () => void) => { change(); setShown(PAGE); setLast(null); };

  const cell = (card: TicketCard, field: FieldName, says: string, content: ReactNode) => (
    <td className={`tl-${field}`}>
      <button
        type="button" className="tl-cell" data-cell={`${card.id}:${field}`} aria-haspopup="dialog" aria-expanded={asked?.field === field && asked.ids.length === 1 && asked.ids[0] === card.id}
        aria-label={`${FIELD_LABELS[field]} of #${card.number}: ${says}`} title={says} onClick={(e: MouseEvent<HTMLButtonElement>) => ask(field, [card.id], e.currentTarget)}
      >
        {content}
      </button>
    </td>
  );
  const row = (issue: IssueRow) => {
    const card = cards.get(issue.number)!;
    const ticket = ticketOf(issue);
    const can = free(issue);
    const on = can && picked.has(card.id);
    const status = card.wontDo ? "Won't do" : nameIn(STATUSES, card.status);
    const day = dayName(issue.createdAt.slice(0, 10), today);
    return (
      <tr key={card.id} className={can ? (on ? "on" : "") : "im-off"}>
        <td className="tl-pick"><label><input type="checkbox" disabled={!can} checked={on} aria-label={`Select #${issue.number}`} onClick={(e) => pick(card.id, e.shiftKey)} onChange={() => {}} /></label></td>
        {can ? cell(card, "type", nameIn(TYPES, card.type), <TypeIcon type={card.type} />) : <td className="tl-type" />}
        <td className="tl-number mono">#{issue.number}</td>
        <td className="tl-title">
          <div>
            <a href={`https://github.com/${repo}/issues/${issue.number}`} target="_blank" rel="noopener noreferrer" id={`title-${card.id}`} title={card.title}><span className="tl-ref">#{issue.number} </span>{card.title}</a>
            {ticket ? <Link className="tg im-tag" href={ticketHref(ticket)}>In Fern as {refOf(ticket)}</Link> : issue.tooLong && <span className="tg im-tag" title="Its text is longer than a ticket can hold">Too long</span>}
          </div>
        </td>
        {can ? (
          <>
            {cell(card, "status", status, <><StatusIcon status={card.status} /><span className="tl-word">{status}</span></>)}
            {cell(card, "priority", nameIn(PRIORITIES, card.priority), <><PriorityIcon priority={card.priority} /><span className={"tl-word" + (card.priority ? "" : " tl-none")}>{nameIn(PRIORITIES, card.priority)}</span></>)}
            {cell(card, "labels", card.labels.join(", ") || "None", card.labels.length ? <><LabelChip label={card.labels[0]} />{card.labels.length > 1 && <span className="tl-more">+{card.labels.length - 1}</span>}</> : <span className="tl-none">None</span>)}
          </>
        ) : <><td className="tl-status" /><td className="tl-priority" /><td className="tl-labels" /></>}
        <td className="tl-updated"><time dateTime={issue.createdAt}>{day}</time></td>
      </tr>
    );
  };

  return (
    <>
      <div className="im-bar">
        <label className="pj-search">
          <Icon n="search" />
          <input type="search" value={query} onChange={(e) => look(() => setQuery(e.target.value))} aria-label="Find an issue" placeholder="Find an issue" autoComplete="off" spellCheck={false} />
        </label>
        <div className="seg" role="group" aria-label="Show">
          {SHOWS.map((s) => <button key={s.value} type="button" className={show === s.value ? "on" : ""} aria-pressed={show === s.value} onClick={() => look(() => setShow(s.value))}>{s.label} {s.value === "all" ? issues.length : issues.filter((i) => i.closed === (s.value === "closed")).length}</button>)}
        </div>
        <label className="im-opt"><input type="checkbox" checked={comments} onChange={(e) => setComments(e.target.checked)} />Bring comments</label>
        <label className="im-opt"><input type="checkbox" checked={keepPrefix} onChange={(e) => setKeepPrefix(e.target.checked)} />Keep prefixes like “[Bug]” in titles</label>
      </div>
      {more && <p className="im-more">This repository has more than 1,000 issues and pull requests. Only the newest are listed.</p>}
      {!rows.length ? <p className="bempty">{query.trim() ? "No issue matches." : show === "open" ? "No open issues." : "No closed issues."}</p> : (
        <div className="tl">
          <table>
            <thead>
              <tr>
                <th className="tl-pick"><label><input type="checkbox" aria-label="Select all issues shown" disabled={!open.length} checked={allOn} ref={(el) => { if (el) el.indeterminate = !allOn && open.some((i) => picked.has(String(i.number))); }} onChange={pickAll} /></label></th>
                {HEADS.map((h) => <th key={h.field} className={`tl-${h.field}`}><span className="im-th">{h.label}</span></th>)}
              </tr>
            </thead>
            <tbody>{rows.map(row)}</tbody>
          </table>
          {found.length > rows.length && <button type="button" className="badd" onClick={() => setShown(shown + PAGE)}>Show {Math.min(PAGE, found.length - rows.length)} more of {found.length}</button>}
          <div className="tl-dock">
            {chosen.length > 0 && (
              <div className="tl-bulk" role="toolbar" aria-label="Change and import the selected issues">
                <b>{chosen.length} selected{unseen > 0 && `, ${unseen} not shown`}</b>
                {BULK.map(({ field, label }) => <button key={field} type="button" disabled={busy} data-cell={`bulk:${field}`} aria-haspopup="dialog" onClick={(e) => ask(field, chosen.map((c) => c.id), e.currentTarget)}>{label}</button>)}
                {tooMany ? <span className="tl-many">Import up to {IMPORT_LIMIT} at a time</span> : (
                  <button type="button" className="im-go" disabled={busy} aria-busy={busy} onClick={() => onImport({ issues: chosen.map(toImport), comments, keepPrefix })}>{busy ? "Importing…" : `Import ${chosen.length}`}</button>
                )}
                <button type="button" className="dm-dots" disabled={busy} aria-label="Clear the selection" title="Clear" onClick={clear}><Icon n="x" /></button>
              </div>
            )}
          </div>
          <p className="pj-sr" role="status">{busy ? "Importing" : chosen.length ? `${chosen.length} selected` : ""}</p>
        </div>
      )}
      <FieldMenu asked={asked} all={[...cards.values(), ...there]} today={today} onEdit={edit} onClose={close} />
    </>
  );
}
