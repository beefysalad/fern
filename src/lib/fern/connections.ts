import type { McpArea } from "./api-token-shape";

/** Fern keeps 30 days of tool-call history, so "unused" can only mean "no recorded call in this window". */
export const IDLE_DAYS = 30;
const DAY_MS = 86_400_000;

/** The marker `via` carries when a connection returns to an app on this computer (a loopback address). */
export const THIS_COMPUTER = "this computer";

/** One approved app, as the server lists it. Dates may arrive as strings once they have crossed the network. */
export type Connection = {
  id: string;
  clientName: string;
  /** False when the app gave no name, so `clientName` is a placeholder and must never be used to group. */
  named: boolean;
  canWrite: boolean;
  areas: McpArea[];
  createdAt: Date | string;
  /** The later of the first approval and the latest re-approval. */
  approvedAt: Date | string;
  /** The newest recorded tool call, successful or not; null if none is on record. */
  lastUsedAt: Date | string | null;
  /** Sorted hosted hostnames the app returns to, plus "this computer" when any return address is loopback. */
  via: string[];
};

export type ConnectionGroup = {
  key: string;
  name: string;
  via: string[];
  /** Newest activity first. */
  connections: Connection[];
  lastUsedAt: Date | null;
  canWrite: boolean;
  /** Ids of the connections that are unused right now. */
  unusedIds: string[];
};

const time = (d: Date | string) => new Date(d).getTime();

/** Calls at or after this count as recent; approvals strictly before it count as old. */
export function idleCutoff(now: Date): Date {
  return new Date(now.getTime() - IDLE_DAYS * DAY_MS);
}

/** Approved before the cutoff and no recorded tool call at or after it. */
export function isUnused(c: Connection, now: Date): boolean {
  const cutoff = idleCutoff(now).getTime();
  return time(c.approvedAt) < cutoff && (c.lastUsedAt === null || time(c.lastUsedAt) < cutoff);
}

/** The later of the last approval and the last recorded call. */
export function lastActivity(c: Connection): Date {
  return new Date(Math.max(time(c.approvedAt), c.lastUsedAt === null ? -Infinity : time(c.lastUsedAt)));
}

export function relative(from: number, now: number): string {
  const s = Math.max(0, Math.floor((now - from) / 1000));
  if (s < 60) return "just now";
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} minute${m === 1 ? "" : "s"} ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} hour${h === 1 ? "" : "s"} ago`;
  const d = Math.floor(h / 24);
  return d === 1 ? "yesterday" : `${d} days ago`;
}

/** What to say about a connection's tool calls. Missing history is never presented as proof that it was never used. */
export function usageText(c: Connection, now: Date): string {
  const cutoff = idleCutoff(now).getTime();
  if (c.lastUsedAt !== null && time(c.lastUsedAt) >= cutoff) return `Last used ${relative(time(c.lastUsedAt), now.getTime())}`;
  if (c.lastUsedAt !== null || time(c.createdAt) < cutoff) return `No tool calls in the last ${IDLE_DAYS} days`;
  return "No tool calls yet";
}

/** "through claude.ai", "through claude.ai and this computer"; empty when the app only returns to this computer. */
export function viaText(via: string[]): string {
  const hosted = via.filter((v) => v !== THIS_COMPUTER);
  if (hosted.length === 0) return "";
  return `through ${hosted.join(", ")}${via.includes(THIS_COMPUTER) ? ` and ${THIS_COMPUTER}` : ""}`;
}

/** The same for a whole group: "No tool calls yet" only when every connection in it would say so. */
export function groupUsageText(g: Pick<ConnectionGroup, "connections" | "lastUsedAt">, now: Date): string {
  if (g.lastUsedAt !== null && g.lastUsedAt.getTime() >= idleCutoff(now).getTime()) return `Last used ${relative(g.lastUsedAt.getTime(), now.getTime())}`;
  const allNew = g.lastUsedAt === null && g.connections.every((c) => usageText(c, now) === "No tool calls yet");
  return allNew ? "No tool calls yet" : `No tool calls in the last ${IDLE_DAYS} days`;
}

/**
 * Group connections for display only (never identity or authorization): the same exact trimmed self-declared name and the
 * same return-address class. Unnamed apps stay one group each. Groups and their connections run newest activity first.
 */
export function groupConnections(list: Connection[], now: Date): ConnectionGroup[] {
  const byKey = new Map<string, Connection[]>();
  for (const c of list) {
    const key = c.named ? `n:${JSON.stringify([c.clientName.trim(), [...c.via].sort()])}` : `u:${c.id}`;
    const bucket = byKey.get(key);
    if (bucket) bucket.push(c);
    else byKey.set(key, [c]);
  }
  const newest = (a: Connection, b: Connection) => time(lastActivity(b)) - time(lastActivity(a)) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const groups: ConnectionGroup[] = [];
  for (const [key, bucket] of byKey) {
    const connections = [...bucket].sort(newest);
    const used = connections.flatMap((c) => (c.lastUsedAt === null ? [] : [time(c.lastUsedAt)]));
    groups.push({
      key,
      name: connections[0].clientName.trim(),
      via: [...connections[0].via].sort(),
      connections,
      lastUsedAt: used.length ? new Date(Math.max(...used)) : null,
      canWrite: connections.some((c) => c.canWrite),
      unusedIds: connections.filter((c) => isUnused(c, now)).map((c) => c.id),
    });
  }
  const act = (g: ConnectionGroup) => time(lastActivity(g.connections[0]));
  return groups.sort((a, b) => act(b) - act(a) || a.name.localeCompare(b.name) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}
