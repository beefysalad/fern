"use client";

import { useState, type ReactNode } from "react";
import { CalendarIcon } from "lucide-react";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { fromYmdLocal, timeOptions, toYmdLocal } from "@/lib/fern/fields";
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

/** A time of day (minutes after midnight) picked from a list every `step` minutes (5 by default), in 12-hour time. */
export function TimeChoice({ value, onChange, step = 5, ...rest }: {
  value: number | null; onChange: (minutes: number) => void; step?: number; id?: string; ariaLabel?: string; disabled?: boolean; className?: string; size?: "sm" | "default";
}) {
  return <Choice value={value} onChange={onChange} options={timeOptions(step, value)} placeholder="Pick a time" {...rest} />;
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
