const EVENT = "fern:rename-page";

/**
 * Asks the open page to focus its title. Rename on another page goes there with #rename instead; on the page that is
 * already open that would not remount it, so nothing would focus.
 */
export function requestRename(pageId: string): void {
  window.dispatchEvent(new CustomEvent<string>(EVENT, { detail: pageId }));
}

/** Calls `focus` whenever Rename is asked for page `pageId`. Returns the unsubscribe. */
export function onRenameRequest(pageId: string, focus: () => void): () => void {
  const h = (e: Event) => (e as CustomEvent<string>).detail === pageId && focus();
  window.addEventListener(EVENT, h);
  return () => window.removeEventListener(EVENT, h);
}
