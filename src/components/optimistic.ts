import type { QueryClient } from "@tanstack/react-query";
import type { Ledger } from "@/lib/fern/optimistic-ledger";

/**
 * Every optimistic write that patches one cache, whichever ledger or query key it uses. The cache is refetched only
 * when the group is idle, so a refetch never overwrites another pending patch, and every key written to meanwhile is
 * invalidated then. Actions that write to the same cache share one group.
 */
export type PendingGroup = { count: number; keys: Map<string, readonly unknown[]> };
export const createPendingGroup = (): PendingGroup => ({ count: 0, keys: new Map() });
const defaultGroups = new WeakMap<object, PendingGroup>();
const groupOf = (ledger: object) => {
  let g = defaultGroups.get(ledger);
  if (!g) defaultGroups.set(ledger, (g = createPendingGroup()));
  return g;
};

async function flush(client: QueryClient, group: PendingGroup): Promise<void> {
  if (group.count > 0) return;
  const keys = [...group.keys.values()];
  group.keys.clear();
  await Promise.all(keys.map((k) => client.invalidateQueries({ queryKey: k }).catch(() => {})));
}

/** A write that is not itself a patch (create, delete) still refetches only once the group is idle. */
export async function invalidateWhenIdle(client: QueryClient, group: PendingGroup, queryKey: readonly unknown[]): Promise<void> {
  group.keys.set(JSON.stringify(queryKey), queryKey);
  await flush(client, group);
}

/**
 * One optimistic write on one item of a cached query. The patch shows at once; when the last
 * pending write on the item settles, the item is set to what the server holds (successful
 * writes only). The cache is refetched only when no write is pending in its group, and then
 * every key written meanwhile is refetched, so a refetch never overwrites another item's patch.
 * A failed send is rethrown after reconciling.
 */
export async function runOptimistic<L, T, R>(o: {
  client: QueryClient;
  ledger: Ledger<T>;
  queryKey: readonly unknown[];
  itemKey: string;
  read: (data: L) => T | undefined;
  write: (data: L, v: T) => L;
  apply: (v: T) => T;
  send: () => Promise<R>;
  /** The writes that share this cache. Default: one group per ledger. */
  group?: PendingGroup;
  /** What to refetch once idle. Default: `queryKey`. */
  invalidate?: readonly unknown[];
}): Promise<R> {
  const { client, ledger, queryKey } = o;
  const group = o.group ?? groupOf(ledger);
  const refetch = o.invalidate ?? queryKey;
  // The same item under two query keys (the same habit on two days) is two ledger entries.
  const itemKey = JSON.stringify(queryKey) + "|" + o.itemKey;
  group.count++;
  try {
    await client.cancelQueries({ queryKey });
    const data = client.getQueryData<L>(queryKey);
    const current = data === undefined ? undefined : o.read(data);
    if (current === undefined) return await o.send();
    const token = ledger.begin(itemKey, current, o.apply);
    let ok = false;
    try {
      client.setQueryData<L>(queryKey, (d) => (d === undefined ? d : o.write(d, o.apply(current))));
      const result = await o.send();
      ok = true;
      return result;
    } finally {
      const settled = ledger.settle(token, ok);
      if (settled) client.setQueryData<L>(queryKey, (d) => (d === undefined ? d : o.write(d, settled.value)));
    }
  } finally {
    group.count--;
    group.keys.set(JSON.stringify(refetch), refetch);
    await flush(client, group);
  }
}
