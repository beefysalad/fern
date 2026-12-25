"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { CalendarIcon, ClockIcon } from "lucide-react";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { fromYmdLocal, toYmdLocal } from "@/lib/fern/fields";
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

const ROW = 36;
const HOURS = Array.from({ length: 12 }, (_, i) => String(i + 1));
const MINUTES = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, "0"));
const HALVES = ["AM", "PM"];

/** One snapping column of a time wheel. The row under the highlight is the value; scroll, click a row, or press the arrow keys. */
function Wheel({ items, index, onPick, label, className }: { items: string[]; index: number; onPick: (i: number) => void; label: string; className?: string }) {
  const el = useRef<HTMLDivElement>(null);
  const timer = useRef(0);
  useEffect(() => {
    if (el.current && Math.round(el.current.scrollTop / ROW) !== index) el.current.scrollTo({ top: index * ROW });
  }, [index]);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  // Wait for the scroll to stop, then read the row that snapped into place.
  const settle = () => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      if (!el.current) return;
      const i = Math.min(items.length - 1, Math.max(0, Math.round(el.current.scrollTop / ROW)));
      if (i !== index) onPick(i);
    }, 90);
  };
  return (
    <div
      ref={el}
      role="listbox"
      aria-label={label}
      tabIndex={0}
      onScroll={settle}
      onKeyDown={(e) => {
        if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
        e.preventDefault();
        onPick(Math.min(items.length - 1, Math.max(0, index + (e.key === "ArrowUp" ? -1 : 1))));
      }}
      className={cn("h-[180px] snap-y snap-mandatory overflow-y-auto py-[72px] outline-none [scrollbar-width:none] [&::-webkit-scrollbar]:hidden", className)}
    >
      {items.map((t, i) => (
        <div
          key={t}
          role="option"
          aria-selected={i === index}
          onClick={() => onPick(i)}
          className={cn("grid h-9 cursor-pointer snap-center place-items-center text-base tabular-nums text-muted-foreground", i === index && "font-semibold text-foreground")}
        >
          {t}
        </div>
      ))}
    </div>
  );
}

/** A time of day (minutes after midnight) set on three scroll wheels: hour, minute (every minute) and AM/PM. */
export function TimeChoice({ value, onChange, id, ariaLabel, disabled, className, placeholder = "Pick a time" }: {
  value: number | null; onChange: (minutes: number) => void; step?: number; id?: string; ariaLabel?: string; disabled?: boolean; className?: string; size?: "sm" | "default"; placeholder?: string;
}) {
  const base = value ?? 540;
  const hour = ((Math.floor(base / 60) + 11) % 12) + 1;
  const minute = base % 60;
  const pm = base >= 720;
  const set = (h: number, m: number, p: boolean) => onChange(((h % 12) + (p ? 12 : 0)) * 60 + m);
  return (
    <Popover>
      <PopoverTrigger
        id={id}
        aria-label={ariaLabel}
        disabled={disabled}
        className={cn(
          "fd-trigger inline-flex h-8 items-center gap-2 rounded-lg border border-input bg-transparent px-2.5 text-sm whitespace-nowrap outline-none transition-colors hover:bg-muted focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50 dark:bg-input/30 dark:hover:bg-input/50",
          value == null && "text-muted-foreground",
          className,
        )}
      >
        <ClockIcon className="size-4 text-muted-foreground" />
        {value != null ? fmt(value) : placeholder}
      </PopoverTrigger>
      <PopoverContent className="w-auto p-2" align="start">
        <div className="relative flex gap-1 [mask-image:linear-gradient(transparent,black_32%,black_68%,transparent)]" role="group" aria-label="Pick a time">
          <div className="pointer-events-none absolute inset-x-0 top-[72px] h-9 rounded-md bg-muted" aria-hidden="true" />
          <Wheel label="Hour" items={HOURS} index={hour - 1} onPick={(i) => set(i + 1, minute, pm)} className="relative w-16" />
          <Wheel label="Minute" items={MINUTES} index={minute} onPick={(i) => set(hour, i, pm)} className="relative w-16" />
          <Wheel label="AM or PM" items={HALVES} index={pm ? 1 : 0} onPick={(i) => set(hour, minute, i === 1)} className="relative w-16" />
        </div>
      </PopoverContent>
    </Popover>
  );
}

/** Where focus goes when a calendar opens: the day, not the arrow to another month, which comes first. */
export const onDay = () => document.querySelector<HTMLElement>('[data-slot="popover-content"] td button[tabindex="0"]') ?? true;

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
      <PopoverContent className="w-auto p-0" align="start" initialFocus={onDay}>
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
