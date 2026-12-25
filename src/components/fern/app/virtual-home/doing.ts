/** What the character watches, reads or listens to. Only Virtual Home knows about it: it is not saved to the account. */
import type { VaultItemView } from "@/lib/fern/vault";

export type DoingUse = "tv" | "chair" | "deck";
export type Doing = {
  use: DoingUse;
  /** The Vault item, or null for music. */
  item: string | null;
  since: number;
  /** The Flow session that was already running then, if any. */
  flow: string | null;
};

const LONGEST = 4 * 3_600_000;
export const isTooLong = (doing: Doing, now: number) => now - doing.since >= LONGEST;

/** Starting Flow ends it, and so does finishing or deleting the item in Vault. `items` is undefined until Vault has been read. */
export const isOver = (doing: Doing, flow: string | null, items: readonly Pick<VaultItemView, "id" | "doneAt">[] | undefined) =>
  (flow !== null && flow !== doing.flow) || (doing.item !== null && !!items && !items.some((i) => i.id === doing.item && i.doneAt === null));
