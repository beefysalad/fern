/**
 * The page editors in this tab that may hold text the server does not have yet, so that signing out can save them
 * first. Signing out removes this browser's page drafts, so such text would otherwise be lost. A page stays here
 * after you leave it for as long as its save is still pending, since that save keeps retrying in the background.
 * One entry per page: an editor opened again for the same page replaces the old one.
 */
export type OpenPage = { title: () => string; hasUnsaved: () => boolean; flush: () => Promise<unknown> };

const open = new Map<string, OpenPage>();

export function trackOpenPage(pageId: string, page: OpenPage): void {
  open.set(pageId, page);
}

/** Removes the entry, unless a newer editor for the same page has replaced it. */
export function untrackOpenPage(pageId: string, page: OpenPage): void {
  if (open.get(pageId) === page) open.delete(pageId);
}

/** Saves every tracked page now. Resolves with the titles of those still unsaved (a failed or conflicted save counts). */
export async function saveOpenPages(): Promise<string[]> {
  const pages = [...open.values()];
  await Promise.all(pages.map((p) => p.flush().catch(() => undefined)));
  return pages.filter((p) => p.hasUnsaved()).map((p) => p.title());
}
