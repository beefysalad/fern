// The optional fields of a ticket: what they are called, and reading what was typed into one.
import { refOf, ticketPatchSchema, type TicketCard, type TicketFields } from "./tickets";

export type FieldKey = Exclude<keyof TicketFields, "priority">;
/** The fields that are typed rather than picked. */
export type TypedKey = "prUrl" | "branch" | "labels" | "shipsIn" | "environment" | "linkUrl" | "issueUrl";

export const FIELDS: { key: FieldKey; label: string; placeholder?: string }[] = [
  { key: "size", label: "Size" },
  { key: "parent", label: "Epic or parent" },
  { key: "labels", label: "Labels", placeholder: "mobile, sync" },
  { key: "startDate", label: "Start date" },
  { key: "dueDate", label: "Due date" },
  { key: "shipsIn", label: "Version", placeholder: "v1.4.0" },
  { key: "environment", label: "Environment", placeholder: "Safari on iPhone" },
  { key: "branch", label: "Branch", placeholder: "fix/undo-stack" },
  { key: "prUrl", label: "Pull request", placeholder: "https://github.com/you/app/pull/12" },
  { key: "issueUrl", label: "GitHub issue", placeholder: "https://github.com/you/app/issues/12" },
  { key: "pageId", label: "Fern page" },
  { key: "linkUrl", label: "Other link", placeholder: "https://" },
  { key: "blockedBy", label: "Blocked by" },
  { key: "relatesTo", label: "Relates to" },
];

export function isSet(fields: Partial<TicketFields>, key: FieldKey): boolean {
  const value = fields[key];
  return Array.isArray(value) ? value.length > 0 : value !== null && value !== undefined && value !== "";
}

export const cleared = (key: FieldKey): Partial<TicketFields> => ({ [key]: key === "labels" || key === "blockedBy" || key === "relatesTo" ? [] : null });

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

export type LinkOption = { value: number; label: string; done: boolean };

/** The open tickets this one can be linked to, and the ones it already is, whatever became of them. */
export function linkOptions(tickets: TicketCard[], self: { key: string; number?: number }, chosen: number[]): LinkOption[] {
  const known = tickets.filter((t) => t.number !== self.number && (t.status !== "DONE" || chosen.includes(t.number)))
    .map((t) => ({ value: t.number, label: `${refOf(t)} ${t.title}`, done: t.status === "DONE" }));
  const gone = chosen.filter((number) => !tickets.some((t) => t.number === number))
    .map((number) => ({ value: number, label: refOf({ key: self.key, number }), done: false }));
  return [...known, ...gone];
}
