"use client";

import type { ReactNode, RefObject } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { CARD_FIELDS, GROUPS, LIST_GROUPS, PRIORITY_CHOICES, type BoardSetup, type CardField, type Filters, type Group, type ListGroup, type View } from "@/lib/fern/board-view";
import { TICKET_LIMITS, WORK_TYPES, type TicketCard } from "@/lib/fern/tickets";
import { Choice } from "../../fields";
import { Icon } from "../../icon";
import { PickList } from "./pick-list";
import { LabelDot, PriorityIcon, TypeIcon } from "./ticket-marks";

const VIEWS: { value: View; label: string }[] = [{ value: "board", label: "Board" }, { value: "list", label: "List" }, { value: "timeline", label: "Timeline" }];

export function ViewTabs({ view, onView }: { view: BoardSetup["view"]; onView: (view: BoardSetup["view"]) => void }) {
  return (
    <div className="pj-tabs" role="group" aria-label="View">
      {VIEWS.map(({ value, label }) => (
        <button key={value} type="button" aria-pressed={view === value} onClick={() => onView(value)}><Icon n={value} />{label}</button>
      ))}
    </div>
  );
}

const TYPE_OPTIONS = WORK_TYPES.map((t) => ({ ...t, mark: <TypeIcon type={t.value} /> }));
const PRIORITY_OPTIONS = PRIORITY_CHOICES.map((p) => ({ ...p, mark: <PriorityIcon priority={p.value === "NONE" ? null : p.value} /> }));
const KEYS: [string, string][] = [
  ["/", "Search"], ["C", "Add a ticket"], ["Tab", "Next card or button"], ["Arrow keys", "Move the card"], ["Enter", "Open the ticket"], ["Space", "Quick view"], ["M", "Actions for the card"], ["Esc", "Close quick view"],
];

/** A filter names the first thing it is set to. */
function Filter<T extends string | number>({ name, value, options, empty, onChange }: { name: string; value: T[]; options: { value: T; label: string; mark?: ReactNode }[]; empty: string; onChange: (value: T[]) => void }) {
  const first = options.find((o) => o.value === value[0])?.label;
  const text = value.length ? `${name}: ${first}${value.length > 1 ? ` +${value.length - 1}` : ""}` : name;
  return <PickList<T> many label={text} className={"pj-fbtn" + (value.length ? " on" : "")} value={value} options={options} empty={empty} onChange={onChange} trigger={<><span>{text}</span><Icon n="chevr" style={{ transform: "rotate(90deg)" }} /></>} />;
}

export function BoardBar({ setup, tickets, search, searchBox, onSearch, onChange, onClear }: {
  setup: BoardSetup; tickets: TicketCard[]; search: string; searchBox: RefObject<HTMLInputElement | null>; onSearch: (search: string) => void;
  onChange: (part: Partial<BoardSetup>) => void; /** Null when nothing is narrowed. */ onClear: (() => void) | null;
}) {
  const { filters, hidden, group, view } = setup;
  const set = (part: Partial<Filters>) => onChange({ filters: { ...filters, ...part } });
  const labels = [...new Set(tickets.flatMap((t) => t.labels))].sort((a, b) => a.localeCompare(b));
  const epics = tickets.filter((t) => t.type === "EPIC");
  return (
    <div className="pj-bar">
      <label className="pj-search">
        <Icon n="search" />
        <input ref={searchBox} type="search" value={search} maxLength={TICKET_LIMITS.title} onChange={(e) => onSearch(e.target.value)} onKeyDown={(e) => { if (e.key === "Escape") e.currentTarget.blur(); }} aria-label="Search tickets" placeholder="Search tickets" autoComplete="off" spellCheck={false} />
        <kbd aria-hidden="true">/</kbd>
      </label>
      <Filter name="Type" value={filters.types} options={TYPE_OPTIONS} empty="" onChange={(types) => set({ types })} />
      <Filter name="Priority" value={filters.priorities} options={PRIORITY_OPTIONS} empty="" onChange={(priorities) => set({ priorities })} />
      <Filter name="Label" value={filters.labels} options={labels.map((label) => ({ value: label, label, mark: <LabelDot label={label} /> }))} empty="No labels yet" onChange={(next) => set({ labels: next })} />
      <Filter name="Epic" value={filters.epics} options={epics.length ? [...epics.map((e) => ({ value: e.number, label: e.title, mark: <TypeIcon type="EPIC" color={e.color} /> })), { value: 0, label: "No epic" }] : []} empty="No epics yet" onChange={(next) => set({ epics: next })} />
      {onClear && <button type="button" className="pj-fbtn plain" onClick={onClear}>Clear</button>}
      {view === "list" && (
        <div className="pj-bar-r">
          <Choice<ListGroup> className={"pj-fbtn" + (setup.listGroup ? " on" : "")} ariaLabel="Group" size="sm" value={setup.listGroup} options={LIST_GROUPS} onChange={(listGroup) => onChange({ listGroup })} />
        </div>
      )}
      {view === "board" && (
        <div className="pj-bar-r">
          <Choice<Group> className={"pj-fbtn" + (group ? " on" : "")} ariaLabel="Group" size="sm" value={group} options={GROUPS} onChange={(next) => onChange({ group: next })} />
          <PickList<CardField>
            many label="Card fields" className="pj-fbtn plain" empty="" options={CARD_FIELDS} value={CARD_FIELDS.map((f) => f.value).filter((f) => !hidden.includes(f))}
            onChange={(shown) => onChange({ hidden: CARD_FIELDS.map((f) => f.value).filter((f) => !shown.includes(f)) })} trigger={<><Icon n="eye" />Card fields</>}
          />
          <Popover>
            <PopoverTrigger type="button" className="dm-dots pj-keys" aria-label="Keyboard shortcuts" title="Keyboard shortcuts"><Icon n="keys" /></PopoverTrigger>
            <PopoverContent align="end" className="pj-keys-list gap-0 p-3">
              <dl>{KEYS.map(([key, does]) => <div key={key}><dt>{does}</dt><dd><kbd>{key}</kbd></dd></div>)}</dl>
            </PopoverContent>
          </Popover>
        </div>
      )}
    </div>
  );
}
