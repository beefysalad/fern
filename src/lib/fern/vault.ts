export type VaultKind = "MOVIE" | "SERIES" | "VIDEO" | "ARTICLE";

export type VaultItemView = {
  id: string;
  kind: VaultKind;
  title: string;
  url: string | null;
  sourceHost: string | null;
  tmdbId: number | null;
  year: number | null;
  lengthMins: number | null;
  posterPath: string | null;
  imageUrl: string | null;
  note: string | null;
  favorite: boolean;
  /** When a series was started. Set and not finished means it is being watched. */
  startedAt: string | null;
  season: number | null;
  episode: number | null;
  doneAt: string | null;
  createdAt: string;
};

export const VAULT_LIMITS = { items: 500, title: 200, url: 2000, lengthMin: 1, lengthMax: 1440, note: 300, progressMax: 999 } as const;

/** A series that was started and is not finished. */
export const isWatching = (item: Pick<VaultItemView, "kind" | "startedAt" | "doneAt">): boolean =>
  item.kind === "SERIES" && item.startedAt !== null && item.doneAt === null;

/** "S2 · E4", "S2" or "E4"; null when no progress is set. */
export function progressLabel(item: Pick<VaultItemView, "season" | "episode">): string | null {
  const parts = [item.season !== null ? `S${item.season}` : null, item.episode !== null ? `E${item.episode}` : null].filter(Boolean);
  return parts.length ? parts.join(" · ") : null;
}

/** Empty means none; otherwise a whole number from 1 to 999. */
export function parseProgress(raw: string): { ok: true; value: number | null } | { ok: false } {
  const text = raw.trim();
  if (text === "") return { ok: true, value: null };
  if (!/^\d+$/.test(text)) return { ok: false };
  const value = Number(text);
  return value >= 1 && value <= VAULT_LIMITS.progressMax ? { ok: true, value } : { ok: false };
}

/** How to put a deleted item back: through the intake action that matches how it was saved. */
export type UndoPlan =
  | { action: "title"; kind: "MOVIE" | "SERIES"; tmdbId: number; lengthMins: number | null }
  | { action: "link"; url: string; lengthMins: number | null }
  | { action: "text"; title: string; kind: VaultKind; lengthMins: number | null };

/** What an item holds that its intake action does not bring back: it is written again after a restore. */
export function restorePatch(item: VaultItemView): { note?: string; favorite?: boolean; watching?: boolean; season?: number; episode?: number } {
  const patch: ReturnType<typeof restorePatch> = {};
  if (item.note) patch.note = item.note;
  if (item.favorite) patch.favorite = true;
  if (item.startedAt !== null) patch.watching = true;
  if (item.season !== null) patch.season = item.season;
  if (item.episode !== null) patch.episode = item.episode;
  return patch;
}

export function undoPlan(item: VaultItemView): UndoPlan {
  if (item.tmdbId !== null) return { action: "title", kind: item.kind === "SERIES" ? "SERIES" : "MOVIE", tmdbId: item.tmdbId, lengthMins: item.lengthMins };
  if (item.url) return { action: "link", url: item.url, lengthMins: item.lengthMins };
  return { action: "text", title: item.title, kind: item.kind, lengthMins: item.lengthMins };
}

/**
 * Restores a deleted item only once its delete has finished, and only if the delete went through.
 * Resolves true when nothing is left to undo, false when the restore failed and Undo should stay offered.
 */
export async function undoAfterDelete(deleting: Promise<boolean> | undefined, restore: () => Promise<boolean>): Promise<boolean> {
  if (deleting && !(await deleting.catch(() => false))) return true;
  return restore().catch(() => false);
}

/**
 * The Undo toast after a restore attempt: a failure offers Undo again for the same item, a success
 * clears it. An Undo for a newer delete that appeared meanwhile is never replaced.
 */
export function nextUndo<T extends { id: string }>(current: T | null, item: T, restored: boolean): T | null {
  if (current !== null && current.id !== item.id) return current;
  return restored ? null : item;
}

/**
 * What the list says when no card is shown (and the Vault is not empty). The time window is only
 * blamed when the chosen type has open items that it excludes.
 */
export function emptyState(f: { kindOpen: number; totalOpen: number; windowMins: number | null; plural: string; query?: string; favoritesOnly?: boolean }): { title: string; body: string } {
  if (f.query?.trim()) return { title: "Nothing matches that search", body: "Check the spelling, or search for part of the title or the site it came from." };
  if (f.favoritesOnly) return { title: "No favorites here", body: "Tap the heart on an item to keep it close." };
  if (f.totalOpen === 0) return { title: "All caught up", body: "Everything you saved is finished. Save something new for later." };
  if (f.kindOpen > 0 && f.windowMins !== null) return { title: "Nothing fits that window", body: "Try a longer window, or save something shorter." };
  return { title: `No ${f.plural.toLowerCase()} waiting`, body: "Pick another type, or save something new." };
}

/** A length the Vault can store: a whole number of minutes from 1 to 1,440. */
export function isLengthMins(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= VAULT_LIMITS.lengthMin && value <= VAULT_LIMITS.lengthMax;
}

/** A TMDB poster path the Vault can store and build an image URL from. */
export function isPosterPath(value: unknown): value is string {
  return typeof value === "string" && /^\/[A-Za-z0-9._-]+$/.test(value) && value !== "/." && value !== "/..";
}

/** Empty means "no length" (null). Anything else must be a whole number in range. */
export function parseLength(raw: string): { ok: true; value: number | null } | { ok: false } {
  const text = raw.trim();
  if (text === "") return { ok: true, value: null };
  if (!/^\d+$/.test(text)) return { ok: false };
  const value = Number(text);
  return isLengthMins(value) ? { ok: true, value } : { ok: false };
}

/** C0 control characters that are not whitespace (whitespace is collapsed separately). PostgreSQL refuses NUL in text. */
const CONTROL_CHARS = /[\u0000-\u0008\u000E-\u001F]/g;

/** Fetched text with its control characters made visible as U+FFFD instead of breaking the save. */
export function replaceControls(text: string): string {
  return text.replace(CONTROL_CHARS, "\uFFFD");
}

/** Typed text with NUL is refused rather than rewritten: the database cannot store it. */
export function hasNul(text: string): boolean {
  return text.includes("\u0000");
}

/** A fetched title fitted to the stored limit, never ending in half a surrogate pair. */
export function clipTitle(title: string): string {
  return replaceControls(title).replace(/\s+/g, " ").trim().slice(0, VAULT_LIMITS.title).replace(/[\uD800-\uDBFF]$/, "").trim();
}

export type ParsedInput = { type: "empty" } | { type: "link"; url: string } | { type: "text"; title: string };

export type SubmitPlan<H> = { action: "none" } | { action: "wait" } | { action: "title"; hit: H }
  | { action: "link"; url: string } | { action: "text"; title: string };

/** Moves the highlighted search result one step and stops at the ends. */
export function stepPick(index: number, step: 1 | -1, count: number): number {
  if (count <= 0) return 0;
  return Math.min(count - 1, Math.max(0, index + step));
}

/**
 * What Enter does in the add bar. Typed text waits while its title search is pending, so a quick
 * Enter saves the highlighted match rather than a poster-less copy; once results (or a failure) are in,
 * it takes the highlighted hit (the first unless the person moved) or else the text as typed.
 */
export function submitPlan<H>(parsed: ParsedInput, search: { pending: boolean; hits: readonly H[]; pick?: number }): SubmitPlan<H> {
  if (parsed.type === "empty") return { action: "none" };
  if (parsed.type === "link") return { action: "link", url: parsed.url };
  if (search.pending) return { action: "wait" };
  const chosen = search.hits[search.pick ?? 0] ?? search.hits[0];
  return chosen !== undefined ? { action: "title", hit: chosen } : { action: "text", title: parsed.title };
}

/** Classifies input only; intake validates limits and fetch safety before using a link. */
export function parseInput(text: string): ParsedInput {
  const value = text.trim();
  if (!value) return { type: "empty" };
  if (/^https?:\/\//i.test(value)) return { type: "link", url: value };
  // A bare hostname alone may be a title ("my.notes"); require a slash after it.
  if (/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}(?::\d+)?\/\S*$/i.test(value)) {
    return { type: "link", url: `https://${value}` };
  }
  return { type: "text", title: value };
}

/** Recognizes the specified watch/short-link forms, never hostname suffix matches. */
export function youtubeId(url: URL): string | null {
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return null;
  let id: string | null = null;
  if (url.hostname === "youtu.be") {
    id = /^\/([A-Za-z0-9_-]+)\/?$/.exec(url.pathname)?.[1] ?? null;
  } else if (["youtube.com", "www.youtube.com", "m.youtube.com"].includes(url.hostname) && url.pathname === "/watch") {
    id = url.searchParams.get("v");
  }
  return id && /^[A-Za-z0-9_-]+$/.test(id) ? id : null;
}

/** A duplicate key, not a fetchable URL. Network safety belongs to the previewer. */
export function urlKey(value: string): string | null {
  if (value.length > VAULT_LIMITS.url) return null;
  try {
    const url = new URL(value);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return null;
    const video = youtubeId(url);
    if (video) return `youtube.com/watch?v=${video}`;
    for (const key of [...url.searchParams.keys()]) {
      if (/^utm_/i.test(key) || /^(fbclid|gclid)$/i.test(key)) url.searchParams.delete(key);
    }
    url.searchParams.sort();
    const path = url.pathname.replace(/\/$/, "");
    const query = url.searchParams.toString();
    // WHATWG URL lowercases the host and removes scheme-default ports.
    const key = `${url.host}${path}${query ? `?${query}` : ""}`;
    return key.length <= VAULT_LIMITS.url ? key : null;
  } catch {
    return null;
  }
}

export function readMinutes(words: number): number {
  return Math.max(1, Math.ceil(words / 230));
}

export function posterUrl(path: string | null, size: "w185" | "w342"): string | null {
  if (!isPosterPath(path)) return null;
  return `https://image.tmdb.org/t/p/${size}${path}`;
}

export function lengthLabel(item: Pick<VaultItemView, "kind" | "lengthMins">): string | null {
  const mins = item.lengthMins;
  if (mins === null) return null;
  // An article's time comes from counting its words, so it is an estimate.
  if (item.kind === "ARTICLE") return `~${mins} min read`;
  if (item.kind === "SERIES") return `${mins} min / ep`;
  if (mins < 60) return `${mins} min`;
  const hours = Math.floor(mins / 60), rest = mins % 60;
  return `${hours}h${rest ? ` ${rest}m` : ""}`;
}

export type VaultSort = "newest" | "oldest" | "shortest";

/** Items whose title, source, note or type name contains every word typed. */
export function matchesSearch(item: VaultItemView, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = [item.title, item.sourceHost ?? "", item.note ?? "", item.kind.toLowerCase(), item.year ? String(item.year) : ""].join(" ").toLowerCase();
  return words.every((w) => hay.includes(w));
}

/** A new array in the order asked for; items with no length come last when sorting by shortest. */
export function sortVault(items: VaultItemView[], sort: VaultSort): VaultItemView[] {
  const byNew = (x: VaultItemView, y: VaultItemView) => (x.createdAt === y.createdAt ? (x.id < y.id ? 1 : -1) : x.createdAt < y.createdAt ? 1 : -1);
  const list = [...items];
  if (sort === "oldest") return list.sort((x, y) => byNew(y, x));
  if (sort === "shortest") {
    return list.sort((x, y) => {
      if (x.lengthMins === null && y.lengthMins === null) return byNew(x, y);
      if (x.lengthMins === null) return 1;
      if (y.lengthMins === null) return -1;
      return x.lengthMins - y.lengthMins || byNew(x, y);
    });
  }
  return list.sort(byNew);
}

export function filterVault(
  items: VaultItemView[],
  f: { kind: "all" | VaultKind; windowMins: number | null; includeUnknown: boolean; query?: string; favoritesOnly?: boolean; sort?: VaultSort },
): { shown: VaultItemView[]; hiddenUnknown: number } {
  const matching = items.filter((item) => item.doneAt === null && (f.kind === "all" || item.kind === f.kind) && (!f.favoritesOnly || item.favorite) && matchesSearch(item, f.query ?? ""));
  // With no sort asked for, the list keeps the order it came in (newest first from the server).
  const candidates = f.sort ? sortVault(matching, f.sort) : matching;
  if (f.windowMins === null) return { shown: candidates, hiddenUnknown: 0 };
  const windowMins = f.windowMins;
  // Count items hidden by default, even while included, for a stable toggle label.
  const hiddenUnknown = candidates.filter((item) => item.lengthMins === null).length;
  const shown = candidates.filter((item) => item.lengthMins === null ? f.includeUnknown : item.lengthMins <= windowMins);
  return { shown, hiddenUnknown };
}

/** One of the items, other than `not` when there is a choice. `random` is injectable for tests. */
export function pickOne<T extends { id: string }>(items: readonly T[], not: string | null, random: () => number = Math.random): T | null {
  const pool = items.length > 1 && not !== null ? items.filter((i) => i.id !== not) : items;
  if (!pool.length) return null;
  return pool[Math.min(pool.length - 1, Math.floor(random() * pool.length))];
}

export function summaryLine(shown: number, open: number, windowMins: number | null): string {
  if (windowMins === null) return `${shown} ${shown === 1 ? "item" : "items"} in your Vault`;
  const window = windowMins === 60 ? "an hour"
    : windowMins % 60 === 0 ? `${windowMins / 60} hours`
    : `${windowMins} ${windowMins === 1 ? "minute" : "minutes"}`;
  return `${shown} of ${open} fit in ${window}`;
}

/**
 * Guards against out-of-order responses. Each `begin()` starts a request and returns a check
 * that stays true only while no newer request has begun; `cancel()` invalidates all in flight.
 */
export function latestOnly(): { (): () => boolean; cancel: () => void } {
  let current = 0;
  const begin = () => {
    const mine = ++current;
    return () => mine === current;
  };
  begin.cancel = () => { current += 1; };
  return begin;
}
