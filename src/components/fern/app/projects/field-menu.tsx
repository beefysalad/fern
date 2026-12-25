"use client";

import { useState } from "react";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent } from "@/components/ui/popover";
import { fromYmdLocal, toYmdLocal } from "@/lib/fern/fields";
import { common, type Edit, type StatusPick } from "@/lib/fern/list-view";
import { parentOptions } from "@/lib/fern/ticket-parent";
import { PRIORITIES, SIZES, STATUSES, WORK_TYPES, type TicketCard, type TicketPriority, type TicketSize, type TicketType } from "@/lib/fern/tickets";
import { LabelDot, PriorityIcon, SizeMark, StatusIcon, TypeIcon } from "./ticket-marks";
import { onDay } from "../../fields";
import { PickBody, type Option } from "./pick-list";

export type FieldName = "status" | "type" | "priority" | "size" | "parent" | "labels" | "due";
export const FIELD_LABELS: Record<FieldName, string> = { status: "Status", type: "Type", priority: "Priority", size: "Size", parent: "Epic or parent", labels: "Labels", due: "Due date" };

/** A field of some tickets being changed, at the cell or button that was pressed. */
export type Asked = { field: FieldName; ids: string[]; anchor: HTMLElement };

const STATUS_OPTIONS: Option<StatusPick>[] = [...STATUSES.map((s) => ({ ...s, mark: <StatusIcon status={s.value} /> })), { value: "WONT_DO", label: "Won't do" }];
const TYPE_OPTIONS: Option<TicketType>[] = WORK_TYPES.map((t) => ({ ...t, mark: <TypeIcon type={t.value} /> }));
const PRIORITY_OPTIONS: Option<TicketPriority | "NONE">[] = [...PRIORITIES.map((p) => ({ ...p, mark: <PriorityIcon priority={p.value} /> })), { value: "NONE", label: "None" }];
const SIZE_OPTIONS: Option<TicketSize | "NONE">[] = [...SIZES.map((s) => ({ ...s, mark: <SizeMark size={s.value} /> })), { value: "NONE", label: "None" }];

/** Opens the menu on a press of its cell, and closes it on the next. Focus goes back to the cell, also when it is drawn anew, unless something else was pressed. */
export function useFieldMenu() {
  const [asked, setAsked] = useState<Asked | null>(null);
  const close = (goBack = true) => {
    const cell = goBack && asked?.anchor.dataset.cell;
    setAsked(null);
    if (cell) requestAnimationFrame(() => (document.querySelector<HTMLElement>(`[data-cell="${CSS.escape(cell)}"]`) ?? document.getElementById(`title-${cell.split(":")[0]}`))?.focus());
  };
  const ask = (field: FieldName, ids: string[], anchor: HTMLElement) => (asked?.anchor === anchor ? close() : setAsked({ field, ids, anchor }));
  return { asked, ask, close };
}

/** One menu for every cell of the list, so that hundreds of rows do not each bring their own. */
export function FieldMenu({ asked, all, today, onEdit, onClose }: { asked: Asked | null; all: TicketCard[]; today: string; onEdit: (tickets: TicketCard[], edit: Edit) => void; onClose: (goBack?: boolean) => void }) {
  if (!asked) return null;
  const { field, anchor } = asked;
  const tickets = asked.ids.flatMap((id) => all.find((t) => t.id === id) ?? []);
  if (!tickets.length) return null;
  const only = tickets.length === 1 ? tickets[0] : null;

  function one<T extends string | number>(value: T | undefined, options: Option<T>[], edit: (picked: T) => Edit, empty = "") {
    // Picking what is set already changes nothing.
    return <PickBody<T> label={FIELD_LABELS[field]} value={value === undefined ? [] : [value]} options={options} empty={empty} onChange={([picked]) => { onClose(); if (picked !== undefined) onEdit(tickets, edit(picked)); }} />;
  }

  const body = () => {
    switch (field) {
      case "status": return one<StatusPick>(common(tickets, (t) => (t.wontDo ? "WONT_DO" : t.status)), STATUS_OPTIONS, (value) => ({ field, value }));
      case "type": return one<TicketType>(common(tickets, (t) => t.type), TYPE_OPTIONS, (value) => ({ field, value }));
      case "priority": return one(common(tickets, (t) => t.priority ?? "NONE"), PRIORITY_OPTIONS, (value) => ({ field, value: value === "NONE" ? null : value }));
      case "size": return one(common(tickets, (t) => t.size ?? "NONE"), SIZE_OPTIONS, (value) => ({ field, value: value === "NONE" ? null : value }));
      case "parent": {
        const options: Option<number>[] = only
          ? parentOptions(all, only, only.type, only.parent)
          : all.filter((t) => t.type === "EPIC" && t.status !== "DONE").map((t) => ({ value: t.number, label: t.title, mark: <TypeIcon type="EPIC" color={t.color} /> }));
        return one(common(tickets, (t) => t.parent ?? 0), [...options, { value: 0, label: "None" }], (value) => ({ field, value: value || null }));
      }
      case "labels": {
        const shared = tickets[0].labels.filter((label) => tickets.every((t) => t.labels.includes(label)));
        const labels = [...new Set(all.flatMap((t) => t.labels))].sort((a, b) => a.localeCompare(b));
        return (
          <PickBody<string>
            many canAdd label="Labels" value={shared} options={labels.map((label) => ({ value: label, label, mark: <LabelDot label={label} /> }))} empty="Type a name to add a label"
            onChange={(next) => {
              const added = next.find((label) => !shared.includes(label));
              const value = added ?? shared.find((label) => !next.includes(label));
              if (value) onEdit(tickets, { field: "label", value, on: added !== undefined });
            }}
          />
        );
      }
      case "due": {
        const due = common(tickets, (t) => t.dueDate);
        const starts = tickets.flatMap((t) => t.startDate ?? []).sort();
        const pick = (value: string | null) => { onClose(); onEdit(tickets, { field, value }); };
        return (
          <>
            <Calendar
              mode="single" autoFocus selected={due ? fromYmdLocal(due) : undefined} defaultMonth={fromYmdLocal(due ?? today)}
              disabled={starts.length ? { before: fromYmdLocal(starts.at(-1)!) } : undefined} onSelect={(day) => (day ? pick(toYmdLocal(day)) : onClose())}
            />
            {tickets.some((t) => t.dueDate) && <button type="button" className="fm-clear" onClick={() => pick(null)}>Clear due date</button>}
          </>
        );
      }
    }
  };

  return (
    <Popover open onOpenChange={(open, { event, reason }) => { if (!open && !(event.target instanceof Node && event.type !== "keydown" && anchor.contains(event.target))) onClose(reason === "escape-key"); }}>
      <PopoverContent
        key={anchor.dataset.cell} anchor={anchor} finalFocus={false}
        initialFocus={field === "due" ? onDay : undefined}
        align="start" aria-label={FIELD_LABELS[field]} className={field === "due" ? "w-auto gap-0 p-0" : "pl gap-0 p-0"}
      >
        {body()}
      </PopoverContent>
    </Popover>
  );
}
