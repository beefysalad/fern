export type Ledger<T> = {
  /** Before patching. Records `confirmed` as the item's confirmed value only when nothing is pending for `key`. */
  begin(key: string, confirmed: T, apply: (v: T) => T): number;
  /** Once per write. When this was the last pending write for `key`, returns the value the server now holds:
   *  the confirmed value with every successful write's `apply` folded over it, in begin order. Else undefined. */
  settle(token: number, ok: boolean): { value: T } | undefined;
  pending(key: string): number;
  /** Writes pending across every key (query hooks invalidate only when this is 0). */
  pendingTotal(): number;
};

type Write<T> = { token: number; apply: (v: T) => T; state: "pending" | "ok" | "failed" };
type Entry<T> = { confirmed: T; writes: Write<T>[] };

export function createLedger<T>(): Ledger<T> {
  const entries = new Map<string, Entry<T>>();
  const keyOf = new Map<number, string>();
  let next = 1;
  let total = 0;

  const pendingOf = (e: Entry<T>) => e.writes.filter((w) => w.state === "pending").length;

  return {
    begin(key, confirmed, apply) {
      let entry = entries.get(key);
      if (!entry) {
        entry = { confirmed, writes: [] };
        entries.set(key, entry);
      }
      const token = next++;
      entry.writes.push({ token, apply, state: "pending" });
      keyOf.set(token, key);
      total++;
      return token;
    },
    settle(token, ok) {
      const key = keyOf.get(token);
      if (key === undefined) return undefined;
      keyOf.delete(token);
      const entry = entries.get(key);
      const write = entry?.writes.find((w) => w.token === token);
      if (!entry || !write) return undefined;
      write.state = ok ? "ok" : "failed";
      total--;
      if (pendingOf(entry) > 0) return undefined;
      entries.delete(key);
      const value = entry.writes.reduce((v, w) => (w.state === "ok" ? w.apply(v) : v), entry.confirmed);
      return { value };
    },
    pending(key) {
      const entry = entries.get(key);
      return entry ? pendingOf(entry) : 0;
    },
    pendingTotal: () => total,
  };
}
