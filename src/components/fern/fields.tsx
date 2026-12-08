"use client";

import { useState, type ReactNode } from "react";
import { CalendarIcon, ClockIcon } from "lucide-react";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { fromYmdLocal, parseTime, toYmdLocal } from "@/lib/fern/fields";
import { fmt } from "@/lib/fern/utils";
import { cn } from "@/lib/utils";

type Option<T> = { value: T; label: string };

/** A shadcn dropdown for a fixed list of choices. */
export function Choice<T extends string | number>({
  value, onChange, options, id, ariaLabel, disabled, className, size = "default", placeholder,
}: {
  value: T | null; onChange: (v: T) => void; options: readonly Option<T>[]; id?: string; ariaLabel?: string;
  disabled?: boolean; className?: string; size?: "sm" | "default"; placeholder?: string;
}) {
  return (
    <Select<T> value={value} onValueChange={(v) => v !== null && onChange(v as T)} items={options as Option<T>[]} disabled={disabled}>
      <SelectTrigger id={id} aria-label={ariaLabel} size={size} className={cn("fd-trigger min-w-0", className)}>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent alignItemWithTrigger={false} className="max-h-72">
        {options.map((o) => <SelectItem key={String(o.value)} value={o.value}>{o.label}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}

/** Scrolls the highlighted option of a column into view when the picker opens. */
const showOn = (el: HTMLButtonElement | null) => el?.scrollIntoView({ block: "center" });

/** A time of day (minutes after midnight): type it, or pick the hour, minute and AM/PM. Minutes step by `step` (5 by default); an off-step value is kept. */
export function TimeChoice({ value, onChange, step = 5, id, ariaLabel, disabled, className, placeholder = "Pick a time" }: {
  value: number | null; onChange: (minutes: number) => void; step?: number; id?: string; ariaLabel?: string; disabled?: boolean; className?: string; size?: "sm" | "default"; placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const base = value ?? 540;
  const hour = ((Math.floor(base / 60) + 11) % 12) + 1;
  const minute = base % 60;
  const pm = base >= 720;
  const set = (h: number, m: number, p: boolean) => onChange(((h % 12) + (p ? 12 : 0)) * 60 + m);
  const minutes = Array.from({ length: Math.ceil(60 / step) }, (_, i) => i * step);
  if (!minutes.includes(minute)) { minutes.push(minute); minutes.sort((x, y) => x - y); }
  const commit = () => {
    const t = parseTime(text, base);
    if (t != null) { onChange(t); setOpen(false); }
  };
  const col = "flex max-h-56 w-14 flex-col gap-0.5 overflow-y-auto pr-0.5";
  const cell = (on: boolean) => cn("rounded-md px-2 py-1.5 text-center text-sm tabular-nums hover:bg-muted", on && "bg-primary text-primary-foreground hover:bg-primary");
  const picked = value != null;
  return (
    <Popover open={open} onOpenChange={(o) => { setOpen(o); if (o) setText(picked ? fmt(value) : ""); }}>
      <PopoverTrigger
        id={id}
        aria-label={ariaLabel}
        disabled={disabled}
        className={cn(
          "fd-trigger inline-flex h-8 items-center gap-2 rounded-lg border border-input bg-transparent px-2.5 text-sm whitespace-nowrap outline-none transition-colors hover:bg-muted focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50 dark:bg-input/30 dark:hover:bg-input/50",
          !picked && "text-muted-foreground",
          className,
        )}
      >
        <ClockIcon className="size-4 text-muted-foreground" />
        {picked ? fmt(value) : placeholder}
      </PopoverTrigger>
      <PopoverContent className="w-auto gap-2 p-2" align="start">
        <input
          className="h-8 w-full rounded-md border border-input bg-transparent px-2 text-sm outline-none focus-visible:border-ring"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); commit(); } }}
          placeholder="Type a time, like 1:30 pm"
          aria-label="Type a time"
          autoComplete="off"
        />
        <div className="flex gap-1" role="group" aria-label="Pick a time">
          <div className={col} role="listbox" aria-label="Hour">
            {Array.from({ length: 12 }, (_, i) => i + 1).map((h) => (
              <button key={h} type="button" role="option" aria-selected={picked && h === hour} ref={picked && h === hour ? showOn : undefined} className={cell(picked && h === hour)} onClick={() => set(h, minute, pm)}>{h}</button>
            ))}
          </div>
          <div className={col} role="listbox" aria-label="Minute">
            {minutes.map((m) => (
              <button key={m} type="button" role="option" aria-selected={picked && m === minute} ref={picked && m === minute ? showOn : undefined} className={cell(picked && m === minute)} onClick={() => set(hour, m, pm)}>{String(m).padStart(2, "0")}</button>
            ))}
          </div>
          <div className="flex w-14 flex-col gap-0.5" role="listbox" aria-label="AM or PM">
            {(["AM", "PM"] as const).map((p) => (
              <button key={p} type="button" role="option" aria-selected={picked && (p === "PM") === pm} className={cell(picked && (p === "PM") === pm)} onClick={() => set(hour, minute, p === "PM")}>{p}</button>
            ))}
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}

/** A day (YYYY-MM-DD) picked on a shadcn calendar in a popover. */
export function DateChoice({ value, onChange, min, max, id, ariaLabel, disabled, className, placeholder = "Pick a date", clearable }: {
  clearable?: boolean; value: string; onChange: (ymd: string) => void; min?: string; max?: string; id?: string; ariaLabel?: string; disabled?: boolean; className?: string; placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const selected = value ? fromYmdLocal(value) : undefined;
  const label = selected?.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: selected.getFullYear() === new Date().getFullYear() ? undefined : "numeric" });
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        id={id}
        aria-label={ariaLabel}
        disabled={disabled}
        className={cn(
          "fd-trigger inline-flex h-8 items-center gap-2 rounded-lg border border-input bg-transparent px-2.5 text-sm whitespace-nowrap outline-none transition-colors hover:bg-muted focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50 dark:bg-input/30 dark:hover:bg-input/50",
          !value && "text-muted-foreground",
          className,
        )}
      >
        <CalendarIcon className="size-4 text-muted-foreground" />
        {label ?? placeholder}
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="start">
        <Calendar
          mode="single"
          selected={selected}
          defaultMonth={selected}
          onSelect={(d) => { if (d) onChange(toYmdLocal(d)); else if (clearable) onChange(""); else return; setOpen(false); }}
          disabled={[...(min ? [{ before: fromYmdLocal(min) }] : []), ...(max ? [{ after: fromYmdLocal(max) }] : [])]}
          autoFocus
        />
      </PopoverContent>
    </Popover>
  );
}

/** Secondary fields folded away so a dialog opens with only what it needs. The summary says what is already set. */
export function MoreOptions({ summary, defaultOpen = false, children }: { summary: string; defaultOpen?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="more">
      <button type="button" className="more-btn" aria-expanded={open} onClick={() => setOpen(!open)}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
        More options
        <small>{summary}</small>
      </button>
      {open && <div className="nt-props">{children}</div>}
    </div>
  );
}
