/**
 * The page editors open in this tab, so that signing out can save them first. Signing out removes this browser's
 * page drafts, so text that has not reached the server by then would otherwise be lost.
 */
type OpenPage = { hasUnsaved: () => boolean; flush: () => Promise<unknown> };

const open = new Set<OpenPage>();

/** Adds an editor; the returned function removes it again. */
export function trackOpenPage(page: OpenPage): () => void {
  open.add(page);
  return () => void open.delete(page);
}

/** Saves every open page now. Resolves true when nothing is left unsaved (a failed or conflicted save counts as unsaved). */
export async function saveOpenPages(): Promise<boolean> {
  const pages = [...open];
  await Promise.all(pages.map((p) => p.flush().catch(() => undefined)));
  return pages.every((p) => !p.hasUnsaved());
}
