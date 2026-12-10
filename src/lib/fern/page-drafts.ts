import type { PageBlock } from "./page-doc";

/** What an unsaved edit looks like in this browser, in case the tab closes before the server hears about it. */
export type PageDraft = { baseRevision: number; hash: string; title: string; doc: PageBlock[]; at: number };

const PREFIX = "fern.page.draft.";
const MAX_AGE = 30 * 24 * 60 * 60 * 1000;

export type DraftStore = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">;

/** A short, stable fingerprint of a title and document, for telling whether a draft is already saved. */
export function hashContent(title: string, doc: unknown): string {
  const text = title + "\u0000" + JSON.stringify(doc);
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36) + ":" + text.length;
}

const keyFor = (userId: string, pageId: string, tabId: string) => `${PREFIX}${userId}.${pageId}.${tabId}`;

/** Set once this tab has signed out: from then on no draft is written, even by a page closing as it leaves. */
let signedOut = false;

export function writeDraft(store: DraftStore, userId: string, pageId: string, tabId: string, draft: PageDraft): void {
  if (signedOut) return;
  try { store.setItem(keyFor(userId, pageId, tabId), JSON.stringify(draft)); } catch { /* Storage full or blocked: the in-memory copy still holds. */ }
}

export function clearDraft(store: DraftStore, userId: string, pageId: string, tabId: string): void {
  try { store.removeItem(keyFor(userId, pageId, tabId)); } catch { /* Nothing to do. */ }
}

function parse(raw: string | null): PageDraft | null {
  try {
    const value = JSON.parse(raw ?? "null") as PageDraft | null;
    return value && typeof value.baseRevision === "number" && typeof value.hash === "string" && Array.isArray(value.doc) && typeof value.title === "string" && typeof value.at === "number" ? value : null;
  } catch { return null; }
}

/** Drafts for one page left by other tabs (or earlier visits), newest first. Never mixes users or pages. */
export function findDrafts(store: DraftStore, userId: string, pageId: string, ownTabId: string): { tabId: string; draft: PageDraft }[] {
  const prefix = `${PREFIX}${userId}.${pageId}.`;
  const found: { tabId: string; draft: PageDraft }[] = [];
  try {
    for (let i = 0; i < store.length; i++) {
      const key = store.key(i);
      if (!key?.startsWith(prefix)) continue;
      const tabId = key.slice(prefix.length);
      const draft = parse(store.getItem(key));
      if (draft && tabId !== ownTabId) found.push({ tabId, draft });
    }
  } catch { /* Unreadable storage means no drafts. */ }
  return found.sort((a, b) => b.draft.at - a.draft.at);
}

/** Removes drafts older than 30 days, and any that cannot be read. */
export function pruneDrafts(store: DraftStore, now = Date.now()): void {
  try {
    const stale: string[] = [];
    for (let i = 0; i < store.length; i++) {
      const key = store.key(i);
      if (!key?.startsWith(PREFIX)) continue;
      const draft = parse(store.getItem(key));
      if (!draft || now - draft.at > MAX_AGE) stale.push(key);
    }
    for (const key of stale) store.removeItem(key);
  } catch { /* Nothing to do. */ }
}

/**
 * Removes every page draft in this browser, for every account, and stops this tab writing new ones: on sign-out,
 * so a shared device keeps no page text (a page that closes as the tab leaves must not write one back).
 */
export function clearAllDrafts(store: DraftStore): void {
  signedOut = true;
  try {
    const mine: string[] = [];
    for (let i = 0; i < store.length; i++) {
      const key = store.key(i);
      if (key?.startsWith(PREFIX)) mine.push(key);
    }
    for (const key of mine) store.removeItem(key);
  } catch { /* Nothing to do. */ }
}

/** Whether this browser holds any page draft (text that was not confirmed saved), for any account. */
export function hasDrafts(store: DraftStore): boolean {
  try {
    for (let i = 0; i < store.length; i++) if (store.key(i)?.startsWith(PREFIX)) return true;
  } catch { /* Nothing to do. */ }
  return false;
}

/** A short description of the drafts held now, so a warning about them can be tied to exactly these and not to later ones. */
export function draftsFingerprint(store: DraftStore): string {
  const keys: string[] = [];
  try {
    for (let i = 0; i < store.length; i++) {
      const key = store.key(i);
      if (key?.startsWith(PREFIX)) keys.push(key + "@" + (parse(store.getItem(key))?.hash ?? ""));
    }
  } catch { /* Nothing to do. */ }
  return keys.sort().join("|");
}
