/** Per-item "+ Task" locks. `adding`: the task is being created or recorded. `unsaved`: the task exists but the briefing could not record it. */
export type ItemLocks = Readonly<Record<string, "adding" | "unsaved">>;

export const isLocked = (locks: ItemLocks, key: string) => locks[key] ?? null;

/** Starts an add. An item that is already locked is left alone, so a second click can never create a second task. */
export function lockAdding(locks: ItemLocks, key: string): ItemLocks {
  return locks[key] ? locks : { ...locks, [key]: "adding" };
}

/** The task was created but the briefing could not record it: stays locked for good, with no plain retry. */
export function lockUnsaved(locks: ItemLocks, key: string): ItemLocks {
  return { ...locks, [key]: "unsaved" };
}

/** Releases an item, but only from the state the signal belongs to (a failed create must not free an unsaved item). */
export function unlock(locks: ItemLocks, key: string, from: "adding" | "unsaved"): ItemLocks {
  if (locks[key] !== from) return locks;
  return Object.fromEntries(Object.entries(locks).filter(([k]) => k !== key));
}
