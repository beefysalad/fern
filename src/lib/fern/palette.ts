// What the Ctrl K box does besides listing rows, kept apart so it can be tested.
import type { QuickTicket } from "./quick-ticket";
import { refOf, type ExactProject, type ExactTicket, type TicketInput } from "./tickets";

/** The marked row is remembered by what it is, so rows arriving above it do not move the mark to another. */
export const markedIndex = (keys: string[], marked: string | null): number => Math.max(0, marked === null ? 0 : keys.indexOf(marked));

/** The row one up or down from the marked one, going round at the ends. */
export const stepKey = (keys: string[], marked: string | null, by: 1 | -1): string | null =>
  keys.length ? keys[(markedIndex(keys, marked) + by + keys.length) % keys.length] : null;

export const SEARCH_DELAY = 200;

/** Searches once typing stops. The returned function cancels it, and a reply that comes afterwards is ignored. */
export function searchLater<T>(text: string, search: (q: string) => Promise<T>, onFound: (q: string, found: T) => void): () => void {
  const q = text.trim();
  if (q.length < 2) return () => {};
  let off = false;
  const timer = setTimeout(() => {
    // A failed search only means no tickets in the list.
    search(q).then((found) => { if (!off) onFound(q, found); }, () => {});
  }, SEARCH_DELAY);
  return () => {
    off = true;
    clearTimeout(timer);
  };
}

type Filing = {
  add: (project: ExactProject, input: TicketInput) => Promise<{ ok: true; ticket: ExactTicket } | { ok: false; message: string }>;
  remove: (ticket: ExactTicket) => unknown;
  toast: (message: string, undo?: () => void) => void;
};

/** Saves a typed ticket, one at a time: asked again while saving, it says so and saves nothing. */
export function createTicketFiler() {
  let saving = false;
  return async ({ key, projectId, type, title }: QuickTicket, { add, remove, toast }: Filing): Promise<{ ok: true } | { ok: false; message: string }> => {
    if (saving) return { ok: false, message: "Still saving the last ticket" };
    saving = true;
    const result = await add({ key, id: projectId }, { type, title });
    saving = false;
    if (!result.ok) return { ok: false, message: result.message };
    toast(`Added ${refOf(result.ticket)}`, () => void remove(result.ticket));
    return { ok: true };
  };
}

type FailedLine = { line: string; problem: string };

/** A ticket line that failed to save after its box was closed, held until it is back in the box or filed. */
export function createKeptLine() {
  let kept: FailedLine | null = null;
  return {
    keep: (failed: FailedLine) => { kept = failed; },
    take: () => {
      const failed = kept;
      kept = null;
      return failed;
    },
    filed: (line: string) => {
      if (kept?.line === line) kept = null;
    },
  };
}
