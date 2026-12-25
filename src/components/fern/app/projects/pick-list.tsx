"use client";

import { useId, useRef, useState, type ReactNode } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Icon } from "../../icon";
import "./pick-list.css";

export type Option<T> = { value: T; label: string; /** Already finished, so drawn quietly. */ done?: boolean; mark?: ReactNode };

/** What the list shows for what was typed: `top` first, and the name that Enter would add. */
export function pickRows<T>(options: Option<T>[], query: string, top: T[], canAdd: boolean): { rows: Option<T>[]; add: string | null } {
  const typed = query.trim();
  const wanted = typed.toLowerCase();
  const found = options.filter((o) => o.label.toLowerCase().includes(wanted));
  const rows = [...found.filter((o) => top.includes(o.value)), ...found.filter((o) => !top.includes(o.value))];
  return { rows, add: canAdd && typed && !options.some((o) => o.label.toLowerCase() === wanted) ? typed : null };
}

type BodyProps<T> = {
  label: string; value: T[]; options: Option<T>[]; onChange: (value: T[]) => void;
  many?: boolean;
  /** A name that is not in the list can be added. Only for text. */
  canAdd?: boolean;
  /** Shown when there is nothing to pick from. */
  empty: string;
};
type Props<T> = BodyProps<T> & { id?: string; /** What to press, in place of the chosen names. */ trigger?: ReactNode; className?: string };

/** The search box and the list, for a popup that is already open. */
export function PickBody<T extends string | number>({ label, value, options, onChange, many = false, canAdd = false, empty }: BodyProps<T>) {
  const listId = useId();
  const [query, setQuery] = useState("");
  /** What was chosen when it opened, so that rows stay where they are while several are picked. */
  const [top] = useState<T[]>(value);
  const [at, setAt] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const { rows, add } = pickRows(options, query, top, canAdd);
  const count = rows.length + (add === null ? 0 : 1);
  const active = Math.min(at, count - 1);

  const pick = (picked: T) => {
    const without = value.filter((v) => v !== picked);
    const isNew = without.length === value.length;
    onChange(isNew ? (many ? [...value, picked] : [picked]) : without);
  };
  const press = (index: number) => {
    if (index < rows.length) return pick(rows[index].value);
    if (add === null) return;
    pick(add as T);
    setQuery("");
    setAt(0);
  };
  const go = (index: number) => {
    setAt(index);
    list.current?.children[index]?.scrollIntoView({ block: "nearest" });
  };

  const row = (index: number, content: ReactNode, selected: boolean, key: string) => (
    <div
      key={key} id={`${listId}-${index}`} role="option" aria-selected={selected} className={"pl-row" + (index === active ? " at" : "")}
      // The cursor stays in the search box.
      onMouseDown={(e) => e.preventDefault()} onMouseMove={() => setAt(index)} onClick={() => press(index)}
    >
      {content}
      {selected && <Icon n="check" />}
    </div>
  );

  return (
    <>
      <input
        className="pl-in" value={query} placeholder={canAdd ? "Search or add" : "Search"} autoComplete="off"
        role="combobox" aria-label={`${label}: search`} aria-expanded aria-controls={listId} aria-activedescendant={count ? `${listId}-${active}` : undefined}
        onChange={(e) => { setQuery(e.target.value); setAt(0); }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === "Enter") { e.preventDefault(); if (count) press(active); return; }
          const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
          if (!step || !count) return;
          e.preventDefault();
          go((active + step + count) % count);
        }}
      />
      <div ref={list} id={listId} className="pl-list" role="listbox" aria-label={label} aria-multiselectable={many || undefined}>
        {rows.map((o, i) => row(i, <span className={"pl-label" + (o.done ? " done" : "")}>{o.mark}{o.label}</span>, value.includes(o.value), String(o.value)))}
        {add !== null && row(rows.length, <span className="pl-label">Add “{add}”</span>, false, "add")}
      </div>
      {!count && <p className="pl-empty">{options.length ? "Nothing matches" : empty}</p>}
    </>
  );
}

/** A list to search and pick from. Picking what is already chosen takes it out again. */
export function PickList<T extends string | number>({ id, trigger, className, ...body }: Props<T>) {
  const { label, value, options, many, onChange } = body;
  const [open, setOpen] = useState(false);
  const chosen = value.map((v) => options.find((o) => o.value === v) ?? { value: v, label: String(v) });
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger id={id} type="button" className={className ?? "tk-flat"} aria-label={trigger ? label : `${label}: ${chosen.map((o) => o.label).join(", ") || "none"}`}>
        {trigger ?? (chosen.length
          ? chosen.map((o) => <span key={o.value} className={many ? "pl-chip" : "pl-one"}>{o.mark}{o.label}</span>)
          : <span className="pl-none">None</span>)}
      </PopoverTrigger>
      <PopoverContent align="start" className="pl gap-0 p-0">
        <PickBody {...body} onChange={(next) => { onChange(next); if (!many) setOpen(false); }} />
      </PopoverContent>
    </Popover>
  );
}
