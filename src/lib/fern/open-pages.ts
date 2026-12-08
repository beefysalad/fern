/**
 * The page editors in this tab that may hold text the server does not have yet, so that signing out can save them
 * first. Signing out removes this browser's page drafts, so such text would otherwise be lost. A page stays here
 * after you leave it for as long as its save is still pending, since that save keeps retrying in the background.
 * Kept per page: opening a page again adds its new editor next to an older one that may still be retrying, and each
 * editor only ever removes itself.
 */
export type OpenPage = { title: () => string; hasUnsaved: () => boolean; flush: () => Promise<unknown> };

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

/** Saves every tracked page now. Resolves with the titles of those still unsaved (a failed or conflicted save counts). */
export async function saveOpenPages(): Promise<string[]> {
  const pages = [...open.values()].flatMap((editors) => [...editors]);
  await Promise.all(pages.map((p) => p.flush().catch(() => undefined)));
  return [...new Set(pages.filter((p) => p.hasUnsaved()).map((p) => p.title()))];
}
