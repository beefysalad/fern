/**
 * The page editors in this tab that may hold text the server does not have yet, so that signing out can save them
 * first. Signing out removes this browser's page drafts, so such text would otherwise be lost. A page stays here
 * after you leave it for as long as its save is still pending, since that save keeps retrying in the background.
 * Kept per page: opening a page again adds its new editor next to an older one that may still be retrying, and each
 * editor only ever removes itself.
 */
export type OpenPage = {
  title: () => string; hasUnsaved: () => boolean; flush: () => Promise<unknown>;
  /** Unsaved text that no retry will send: a conflict, or a save the server refused. Only the person can settle it. */
  needsPerson?: () => boolean;
  /** The unsaved text while the browser holds no copy of it, or else empty: how sign-out sees that it changed since it last asked. */
  unstored?: () => string;
};

const open = new Map<string, Set<OpenPage>>();

export function trackOpenPage(pageId: string, page: OpenPage): void {
  const editors = open.get(pageId) ?? new Set<OpenPage>();
  editors.add(page);
  open.set(pageId, editors);
}

export function untrackOpenPage(pageId: string, page: OpenPage): void {
  const editors = open.get(pageId);
  if (!editors) return;
  editors.delete(page);
  if (!editors.size) open.delete(pageId);
}

/** Saves every tracked page now. Resolves with the titles of those still unsaved that a retry could still send (a failed save counts). */
export async function saveOpenPages(): Promise<string[]> {
  const pages = [...open.values()].flatMap((editors) => [...editors]);
  await Promise.all(pages.map((p) => p.flush().catch(() => undefined)));
  return [...new Set(pages.filter((p) => p.hasUnsaved() && !p.needsPerson?.()).map((p) => p.title()))];
}

/** Titles of tracked pages whose unsaved text only the person can settle, so sign-out must say what it would delete. */
export function pagesNeedingPerson(): string[] {
  const pages = [...open.values()].flatMap((editors) => [...editors]);
  return [...new Set(pages.filter((p) => p.hasUnsaved() && p.needsPerson?.()).map((p) => p.title()))];
}

/** Describes the unsaved text that is in no browser copy either; empty when there is none. */
export function unstoredPrint(): string {
  const pages = [...open.values()].flatMap((editors) => [...editors]);
  return pages.flatMap((p) => {
    const text = p.hasUnsaved() && p.unstored?.();
    return text ? [JSON.stringify([p.title(), text])] : [];
  }).join("|");
}
