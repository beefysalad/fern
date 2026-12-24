// The optional fields of a ticket: what they are called, and reading what was typed into one.
import { refOf, ticketPatchSchema, type TicketCard, type TicketFields } from "./tickets";

export type FieldKey = Exclude<keyof TicketFields, "priority">;
/** The fields that are typed rather than picked. */
export type TypedKey = "prUrl" | "branch" | "labels" | "shipsIn" | "environment" | "linkUrl";

export const FIELDS: { key: FieldKey; label: string; placeholder?: string }[] = [
  { key: "prUrl", label: "GitHub PR", placeholder: "https://github.com/you/app/pull/12" },
  { key: "branch", label: "Branch", placeholder: "fix/undo-stack" },
  { key: "dueDate", label: "Due date" },
  { key: "size", label: "Size" },
  { key: "labels", label: "Labels", placeholder: "mobile, sync" },
  { key: "blockedBy", label: "Blocked by" },
  { key: "shipsIn", label: "Ships in", placeholder: "v1.4.0" },
  { key: "environment", label: "Where it happens", placeholder: "Safari on iPhone" },
  { key: "pageId", label: "Fern page" },
  { key: "linkUrl", label: "Other link", placeholder: "https://" },
];

export function isSet(fields: Partial<TicketFields>, key: FieldKey): boolean {
  const value = fields[key];
  return Array.isArray(value) ? value.length > 0 : value !== null && value !== undefined && value !== "";
}

export const cleared = (key: FieldKey): Partial<TicketFields> => ({ [key]: key === "labels" ? [] : null });

export function typedField(fields: Partial<TicketFields>, key: TypedKey): string {
  const value = fields[key];
  return Array.isArray(value) ? value.join(", ") : value ?? "";
}

const splitLabels = (text: string) => text.split(",").map((label) => label.trim()).filter(Boolean);

/** What was typed, unchecked: for a draft, which is checked when the ticket is created. */
export const draftField = (key: TypedKey, text: string): Partial<TicketFields> => ({ [key]: key === "labels" ? splitLabels(text) : text || null });

export function readField(key: TypedKey, text: string): { ok: true; value: string | string[] | null } | { ok: false; message: string } {
  const parsed = ticketPatchSchema.safeParse({ [key]: key === "labels" ? splitLabels(text) : text });
  return parsed.success ? { ok: true, value: parsed.data[key] ?? null } : { ok: false, message: parsed.error.issues[0].message };
}

/** The open tickets this one can wait on. The one it already waits on stays in the list whatever became of it. */
export function blockerOptions(tickets: TicketCard[], self: { key: string; number?: number }, current: number | null): { value: number; label: string }[] {
  const label = (t: TicketCard) => `${refOf(t)} ${t.title}`;
  const open = tickets.filter((t) => t.status !== "DONE" && t.number !== self.number).map((t) => ({ value: t.number, label: label(t) }));
  if (current === null || open.some((o) => o.value === current)) return open;
  const known = tickets.find((t) => t.number === current);
  return [{ value: current, label: known ? `${label(known)} (done)` : refOf({ key: self.key, number: current }) }, ...open];
}
