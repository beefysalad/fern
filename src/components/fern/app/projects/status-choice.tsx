"use client";

import { STATUSES, type TicketStatus } from "@/lib/fern/tickets";
import { Choice } from "../../fields";

export type StatusTo = { status: TicketStatus; wontDo?: boolean };
type Shown = TicketStatus | "WONT_DO";
const ALL: { value: Shown; label: string }[] = [...STATUSES, { value: "WONT_DO", label: "Won't do" }];

/** Won't do is Done with a mark, but it is picked like a status. A new ticket cannot start as one. */
export function StatusChoice({ id, ariaLabel, className, status, wontDo, drafting, onChange }: {
  id?: string; ariaLabel?: string; className: string; status: TicketStatus; wontDo: boolean; drafting?: boolean; onChange: (to: StatusTo) => void;
}) {
  return (
    <Choice<Shown>
      id={id} ariaLabel={ariaLabel} className={className} value={wontDo ? "WONT_DO" : status} options={drafting ? STATUSES : ALL}
      onChange={(next) => onChange(next === "WONT_DO" ? { status: "DONE", wontDo: true } : next === "DONE" ? { status: next, wontDo: false } : { status: next })}
    />
  );
}

/** The same, drawn as a colored pill. */
export const StatusPill = (props: Omit<Parameters<typeof StatusChoice>[0], "className">) => (
  <StatusChoice {...props} className={`st-pill ${props.wontDo ? "wont" : props.status.toLowerCase()}`} />
);
