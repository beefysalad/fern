import type { QueryClient } from "@tanstack/react-query";
import type { Ledger } from "@/lib/fern/optimistic-ledger";

/**
 * One optimistic write on one item of a cached query. The patch shows at once; when the last
 * pending write on the item settles, the item is set to what the server holds (successful
 * writes only). The query is refetched only when no write is pending anywhere, so a refetch
 * never overwrites another item's patch. A failed send is rethrown after reconciling.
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
}): Promise<R> {
  const { client, ledger, queryKey } = o;
  await client.cancelQueries({ queryKey });
  const data = client.getQueryData<L>(queryKey);
  const current = data === undefined ? undefined : o.read(data);
  if (current === undefined) {
    try {
      return await o.send();
    } finally {
      if (ledger.pendingTotal() === 0) await client.invalidateQueries({ queryKey });
    }
  }
  const token = ledger.begin(o.itemKey, current, o.apply);
  client.setQueryData<L>(queryKey, (d) => (d === undefined ? d : o.write(d, o.apply(current))));
  let ok = false;
  try {
    const result = await o.send();
    ok = true;
    return result;
  } finally {
    const settled = ledger.settle(token, ok);
    if (settled) client.setQueryData<L>(queryKey, (d) => (d === undefined ? d : o.write(d, settled.value)));
    if (ledger.pendingTotal() === 0) await client.invalidateQueries({ queryKey }).catch(() => {});
  }
}
