/** What this browser keeps of Virtual Home, per person: where the character is and what it does. */
import { z } from "zod";
import type { DraftStore } from "./page-drafts";

const PREFIX = "fern:home:";
const savedSchema = z.object({
  /** The time, on the server's clock, of the newest thing the character acted on. Anything older never moves it again. */
  settled: z.number(),
  rest: z.enum(["bed", "pc", "tv", "chair", "deck"]).nullable(),
  /** In bed for the night, not for a nap. */
  night: z.boolean(),
  /** What it watches, reads or listens to: a Vault item, or null for music. No titles are kept. */
  doing: z.object({ use: z.enum(["tv", "chair", "deck"]), item: z.string().nullable(), since: z.number() }).nullable(),
  /** The last pause seen, which tells when a session was resumed. */
  pause: z.object({ id: z.string(), at: z.number(), ms: z.number() }).nullable(),
  place: z.object({ x: z.number(), y: z.number(), facing: z.enum(["down", "up", "right", "left"]) }).nullable(),
});
export type SavedHome = z.infer<typeof savedSchema>;
export type Doing = NonNullable<SavedHome["doing"]>;

export const NEW_HOME: SavedHome = { settled: 0, rest: null, night: false, doing: null, pause: null, place: null };

/** Stands in where the browser blocks storage. It forgets when the page closes. */
const memory = new Map<string, string>();
const inMemory: DraftStore = {
  getItem: (key) => memory.get(key) ?? null,
  setItem: (key, value) => void memory.set(key, value),
  removeItem: (key) => void memory.delete(key),
  key: (i) => [...memory.keys()][i] ?? null,
  get length() { return memory.size; },
};
/** This browser's storage. Only reading `localStorage` can already throw when it is blocked. */
export function homeStore(): DraftStore {
  try { return typeof localStorage === "undefined" ? inMemory : localStorage; } catch { return inMemory; }
}

const read = (store: DraftStore, userId: string): SavedHome | null => {
  try { return savedSchema.parse(JSON.parse(store.getItem(PREFIX + userId) ?? "null")); } catch { return null; }
};
export const readHome = (store: DraftStore, userId: string): SavedHome => read(store, userId) ?? NEW_HOME;

/** Call once when the page opens. Later writes only change what is there, so a page left open cannot bring it back after a sign-out. */
export function openHome(store: DraftStore, userId: string): void {
  try { if (!read(store, userId)) store.setItem(PREFIX + userId, JSON.stringify(NEW_HOME)); } catch { /* It still holds until the tab closes. */ }
}
/** Two open tabs share one home: the tab where something happened last wins. */
export function writeHome(store: DraftStore, userId: string, home: SavedHome): void {
  const kept = read(store, userId);
  if (!kept || kept.settled > home.settled) return;
  try { store.setItem(PREFIX + userId, JSON.stringify(home)); } catch { /* It still holds until the tab closes. */ }
}

/** On sign-out, for a shared device. */
export function clearHomes(store: DraftStore): void {
  try {
    const keys = Array.from({ length: store.length }, (_, i) => store.key(i));
    for (const key of keys) if (key?.startsWith(PREFIX)) store.removeItem(key);
  } catch { /* Nothing was stored either. */ }
}
