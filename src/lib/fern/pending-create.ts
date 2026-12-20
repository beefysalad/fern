/**
 * Follows one new item from the moment it is shown until its save settles, so that Undo always works on the item
 * itself. What is on screen is no guide: the saved copy may be outside the days the calendar loads, or not drawn yet.
 */
export interface PendingCreate {
  /** Takes the item back: now if it is saved, else as soon as it has an id. Only the first call does anything. */
  cancel: () => void;
  cancelled: () => boolean;
}

export function startCreate<T extends { id: string }>(o: {
  save: () => Promise<T>;
  remove: (id: string) => Promise<unknown>;
  /** Saved and still wanted. If it throws, `onSaveFailed` runs. */
  onSaved: (saved: T) => void | Promise<void>;
  /** The save failed. Not called for an item that was taken back: nothing is missing then. */
  onSaveFailed: () => void;
  onRemoved?: () => void;
  /** The saved copy is still there, as far as anyone can tell. */
  onRemoveFailed: (id: string) => void;
  /** Every request is wrapped in these two, so a refresh cannot land in between. */
  begin: () => void;
  end: (ok: boolean) => void;
}): PendingCreate {
  let cancelled = false;
  let savedId: string | null = null;

  const remove = async (id: string): Promise<boolean> => {
    try {
      await o.remove(id);
    } catch {
      o.onRemoveFailed(id);
      return false;
    }
    o.onRemoved?.();
    return true;
  };

  const run = async (): Promise<boolean> => {
    let saved: T;
    try {
      saved = await o.save();
    } catch {
      if (cancelled) o.onRemoved?.();
      else o.onSaveFailed();
      return false;
    }
    if (cancelled) return remove(saved.id);
    savedId = saved.id;
    try {
      await o.onSaved(saved);
      return true;
    } catch {
      if (!cancelled) o.onSaveFailed();
      return false;
    }
  };

  // A callback that throws must not leave the write open, which would hold back every refresh.
  const track = (work: Promise<boolean>) => void work.then(o.end, () => o.end(false));

  o.begin();
  track(run());

  return {
    cancelled: () => cancelled,
    cancel: () => {
      if (cancelled) return;
      cancelled = true;
      if (savedId === null) return; // `run` removes it when the save comes back
      o.begin();
      track(remove(savedId));
    },
  };
}
