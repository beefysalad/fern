// Ticket text the server has not confirmed, kept in this browser in case the tab closes first. Like `page-drafts.ts`.
import { hashContent, type DraftStore } from "./page-drafts";
import type { TicketFields, TicketPriority, TicketSize, TicketStatus, TicketType } from "./tickets";

/** A new ticket being written. Nothing of it is saved until Create, so there is one per person. */
export type NewTicketDraft = {
  key: string; projectId: string; title: string; description: string; type: TicketType; status: TicketStatus; showOnToday: boolean;
  fields: Partial<TicketFields>; at: number;
};

/** Unsaved text of an existing ticket, with the stored text (and, for a description, the revision) it was typed over. */
export type TextCopy = {
  field: "title" | "description" | "leftOff"; projectKey: string; text: string; baseText: string; baseRevision: number | null; at: number;
  /** Its ticket was deleted here. It stays for Undo, but no one can open the ticket to save it. */
  gone?: boolean;
};

const PREFIX = "fern.ticket.draft.";
const MAX_AGE = 30 * 24 * 60 * 60 * 1000;

const newKey = (userId: string) => `${PREFIX}${userId}.new`;
const copyKey = (userId: string, ticketId: string, tabId: string, field: TextCopy["field"]) => `${PREFIX}${userId}.${ticketId}.${tabId}.${field}`;

/** Set once this tab has signed out: from then on nothing is written, even by a ticket closing as the tab leaves. */
let signedOut = false;
/** Leaving after signing out must not be held up: the person was asked about unsaved text before it. */
export const hasSignedOut = (): boolean => signedOut;

// Spelled out rather than taken from tickets.ts, which would load the validation library on the sign-in pages.
const TYPES = { BUG: true, FEATURE: true, IDEA: true, CHORE: true, EPIC: true } satisfies Record<TicketType, true>;
const STATUSES = { BACKLOG: true, NEXT: true, DOING: true, DONE: true } satisfies Record<TicketStatus, true>;
const PRIORITIES = { URGENT: true, HIGH: true, MEDIUM: true, LOW: true } satisfies Record<TicketPriority, true>;
const SIZES = { SMALL: true, MEDIUM: true, LARGE: true } satisfies Record<TicketSize, true>;
const TEXTS = { title: true, description: true, leftOff: true } satisfies Record<TextCopy["field"], true>;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isOneOf = (options: object, value: unknown) => typeof value === "string" && Object.hasOwn(options, value);

const isNumbers = (value: unknown) => Array.isArray(value) && value.every(Number.isInteger);
const isTextOrNull = (value: unknown) => value === null || typeof value === "string";

/** What each field may hold. Limits are left to the server; this only keeps a damaged value from breaking the form. */
const FIELD_IS: Record<keyof TicketFields, (value: unknown) => boolean> = {
  priority: (value) => value === null || isOneOf(PRIORITIES, value),
  size: (value) => value === null || isOneOf(SIZES, value),
  labels: (value) => Array.isArray(value) && value.every((label) => typeof label === "string"),
  blockedBy: isNumbers, relatesTo: isNumbers,
  parent: (value) => value === null || Number.isInteger(value),
  startDate: isTextOrNull, issueUrl: isTextOrNull,
  prUrl: isTextOrNull, branch: isTextOrNull, dueDate: isTextOrNull, shipsIn: isTextOrNull, environment: isTextOrNull, pageId: isTextOrNull, linkUrl: isTextOrNull,
};

function isNewDraft(value: unknown): value is NewTicketDraft {
  return isRecord(value) && typeof value.key === "string" && typeof value.projectId === "string" && typeof value.title === "string" && typeof value.description === "string"
    && isOneOf(TYPES, value.type) && isOneOf(STATUSES, value.status) && typeof value.showOnToday === "boolean"
    && isRecord(value.fields) && typeof value.at === "number";
}

function isCopy(value: unknown): value is TextCopy {
  return isRecord(value) && isOneOf(TEXTS, value.field) && typeof value.projectKey === "string" && typeof value.text === "string" && typeof value.baseText === "string"
    && (value.baseRevision === null || typeof value.baseRevision === "number") && typeof value.at === "number";
}

/** What a key holds, or null when it cannot be read or is over 30 days old. */
function read<T extends { at: number }>(store: DraftStore, key: string, is: (value: unknown) => value is T, now: number): T | null {
  try {
    const value: unknown = JSON.parse(store.getItem(key) ?? "null");
    return is(value) && now - value.at <= MAX_AGE ? value : null;
  } catch { return null; }
}

/** Whether the browser took it. Storage can be full or blocked, and then only the tab holds the text. */
function write(store: DraftStore, key: string, value: NewTicketDraft | TextCopy): boolean {
  if (signedOut) return false;
  try {
    store.setItem(key, JSON.stringify(value));
    return true;
  } catch { return false; }
}

/** What holds text that is nowhere but in this tab. */
const onlyHere = new Map<object, () => boolean>();
const ask = (e: BeforeUnloadEvent) => { if (!signedOut && [...onlyHere.values()].some((needed) => needed())) e.preventDefault(); };

/** Has the browser ask before this tab closes, whatever page is on screen, while `needed`. Call it when that may have changed. */
export function askBeforeClosing(holder: object, needed: () => boolean): void {
  if (needed()) onlyHere.set(holder, needed);
  else onlyHere.delete(holder);
  if (typeof window === "undefined") return;
  if (onlyHere.size) window.addEventListener("beforeunload", ask);
  else window.removeEventListener("beforeunload", ask);
}

function remove(store: DraftStore, key: string): void {
  try { store.removeItem(key); } catch { /* Nothing to do. */ }
}

/** Every ticket key in this browser, for every account. */
function ticketKeys(store: DraftStore): string[] {
  const keys: string[] = [];
  try {
    for (let i = 0; i < store.length; i++) {
      const key = store.key(i);
      if (key?.startsWith(PREFIX)) keys.push(key);
    }
  } catch { /* Unreadable storage holds nothing. */ }
  return keys;
}

const readAny = (store: DraftStore, key: string, now: number) =>
  read<NewTicketDraft | TextCopy>(store, key, key.endsWith(".new") ? isNewDraft : isCopy, now);

/** Also removes a draft that is expired or cannot be read, and leaves out damaged fields. */
export function readNewDraft(store: DraftStore, userId: string, now = Date.now()): NewTicketDraft | null {
  const draft = read(store, newKey(userId), isNewDraft, now);
  if (!draft) {
    clearNewDraft(store, userId);
    return null;
  }
  // Before there could be several, the one blocking ticket was stored as its number.
  const { blockedBy } = draft.fields as { blockedBy?: unknown };
  const fields = Number.isInteger(blockedBy) ? { ...draft.fields, blockedBy: [blockedBy] } : draft.fields;
  const good = Object.entries(fields).filter(([name, value]) => Object.hasOwn(FIELD_IS, name) && FIELD_IS[name as keyof TicketFields](value));
  return { ...draft, fields: Object.fromEntries(good) };
}

export function writeNewDraft(store: DraftStore, userId: string, draft: NewTicketDraft): void {
  write(store, newKey(userId), draft);
}

export function clearNewDraft(store: DraftStore, userId: string): void {
  remove(store, newKey(userId));
}

/** Whether the browser now holds the copy. */
export function writeCopy(store: DraftStore, userId: string, ticketId: string, tabId: string, copy: TextCopy): boolean {
  return write(store, copyKey(userId, ticketId, tabId, copy.field), copy);
}

/** Only once the server has confirmed the text, or the person has chosen to drop it. */
export function clearCopy(store: DraftStore, userId: string, ticketId: string, tabId: string, field: TextCopy["field"]): void {
  remove(store, copyKey(userId, ticketId, tabId, field));
}

/** Removes another tab's copy, unless that tab has typed on since it was read: then it stays, and this gives false. */
export function clearSeenCopy(store: DraftStore, userId: string, ticketId: string, tabId: string, seen: TextCopy, now = Date.now()): boolean {
  const stored = read(store, copyKey(userId, ticketId, tabId, seen.field), isCopy, now);
  if (stored && stored.text !== seen.text) return false;
  clearCopy(store, userId, ticketId, tabId, seen.field);
  return true;
}

/** Copies for one ticket left by other tabs or earlier visits, newest first. Also drops expired and unreadable ones of any ticket. */
export function findCopies(store: DraftStore, userId: string, ticketId: string, ownTabId: string, now = Date.now()): { tabId: string; copy: TextCopy }[] {
  const prefix = `${PREFIX}${userId}.${ticketId}.`;
  const found: { tabId: string; copy: TextCopy }[] = [];
  for (const key of ticketKeys(store)) {
    const value = readAny(store, key, now);
    if (!value) remove(store, key);
    else if (key.startsWith(prefix) && isCopy(value)) {
      const tabId = key.slice(prefix.length, key.lastIndexOf("."));
      if (tabId !== ownTabId) found.push({ tabId, copy: value });
    }
  }
  return found.sort((a, b) => b.copy.at - a.copy.at);
}

/** Notes on every tab's copies of a ticket whether it was deleted. */
export function markCopies(store: DraftStore, userId: string, ticketId: string, { gone }: { gone: boolean }, now = Date.now()): void {
  for (const key of ticketKeys(store)) {
    if (!key.startsWith(`${PREFIX}${userId}.${ticketId}.`)) continue;
    const copy = read(store, key, isCopy, now);
    if (copy) write(store, key, { ...copy, gone });
  }
}

/** Removes the copies of a deleted project's tickets, which cannot come back. */
export function clearProjectCopies(store: DraftStore, userId: string, projectKey: string, now = Date.now()): void {
  for (const key of ticketKeys(store)) {
    if (!key.startsWith(`${PREFIX}${userId}.`) || key === newKey(userId)) continue;
    if (read(store, key, isCopy, now)?.projectKey === projectKey) remove(store, key);
  }
}

/** Removes all ticket text in this browser, for every account, and stops this tab writing more: on sign-out, for a shared device. */
export function clearTicketDrafts(store: DraftStore): void {
  signedOut = true;
  for (const key of ticketKeys(store)) remove(store, key);
}

/** Describes the text held now, except of tickets that are gone, without containing it, so that a warning covers exactly this text and nothing typed later. */
export function ticketDraftsFingerprint(store: DraftStore, now = Date.now()): string {
  return ticketKeys(store).flatMap((key) => {
    const value = readAny(store, key, now);
    if (!value || ("gone" in value && value.gone)) return [];
    return [`${key}@${hashContent("", { ...value, at: 0, gone: false })}`];
  }).sort().join("|");
}
