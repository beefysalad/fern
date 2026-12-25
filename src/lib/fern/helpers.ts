/** The assistants that live in Virtual Home. */
import { assistantLogo } from "./assistant-logo";

export type HelperKind = "claude" | "codex" | "other";
/** Says when it last used Fern, and never what for: that would reveal use of money, sleep or vault. */
export type Helper = { id: string; name: string; kind: HelperKind; lastUsedAt: string | null };
type Connected = { id: string; name: string | null; since: Date; lastUsedAt: Date | null };

const RECENT = 5 * 60_000;

/** Whether it used Fern in the last 5 minutes. `now` is on the server's clock. */
export const isAtWork = (helper: Pick<Helper, "lastUsedAt">, now: number): boolean => helper.lastUsedAt !== null && now - Date.parse(helper.lastUsedAt) < RECENT;

/** App names are chosen by whoever connects the app, so one only picks a look here. */
const kindOf = (name: string): HelperKind => {
  const logo = assistantLogo(name);
  return !logo ? "other" : logo.src.includes("codex") ? "codex" : "claude";
};

/** One helper for Claude, one for Codex and one for each other name, however many times each is connected. Longest connected first. */
export function helpersOf(connected: readonly Connected[]): Helper[] {
  const helpers = new Map<string, Helper>();
  for (const { id, name: given, lastUsedAt } of [...connected].sort((a, b) => a.since.getTime() - b.since.getTime() || (a.id < b.id ? -1 : 1))) {
    const name = given?.trim() || "An app", kind = kindOf(name), used = lastUsedAt?.toISOString() ?? null;
    const key = kind !== "other" ? kind : given?.trim() ? `name:${name}` : `id:${id}`;
    const known = helpers.get(key);
    if (!known) helpers.set(key, { id, name, kind, lastUsedAt: used });
    // The connection used last gives the name.
    else if (used && (!known.lastUsedAt || used > known.lastUsedAt)) helpers.set(key, { ...known, name, lastUsedAt: used });
  }
  return [...helpers.values()];
}

/** Who has the left and the right desk. Claude and Codex have their own; anyone else takes one that is free. */
export function desksFor(helpers: readonly Helper[]): { left: Helper | null; right: Helper | null; rest: Helper[] } {
  let left = helpers.find((h) => h.kind === "claude") ?? null, right = helpers.find((h) => h.kind === "codex") ?? null;
  const rest = helpers.filter((h) => h.kind === "other");
  left ??= rest.shift() ?? null;
  right ??= rest.shift() ?? null;
  return { left, right, rest };
}
