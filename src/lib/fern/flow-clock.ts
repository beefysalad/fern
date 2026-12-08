import { clockLabel } from "./flow";

/** True the first time a session's end (or its break's end) is seen, in any tab: the chime and notification fire once. */
export function shouldAnnounce(kind: "end" | "break", sessionId: string, store: Pick<Storage, "getItem" | "setItem">): boolean {
  const key = `fern.flow.announced.${kind}.${sessionId}`;
  try {
    if (store.getItem(key)) return false;
    store.setItem(key, "1");
  } catch {}
  return true;
}

/** The tab title while a session or break runs: "18:42 · Flow", "Break 3:12 · Flow"; otherwise the page's own title. */
export function titleFor(remainingMs: number | null, onBreak: boolean, base: string): string {
  if (remainingMs === null) return base;
  return `${onBreak ? "Break " : ""}${clockLabel(remainingMs)} · Flow`;
}
