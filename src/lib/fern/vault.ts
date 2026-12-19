import { z } from "zod";

export type VaultKind = "MOVIE" | "SERIES" | "VIDEO" | "ARTICLE";

/** A place the person watches a title: the first link of an item is its default. */
export type WatchLink = { label: string | null; url: string };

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
  /** Up to 5 links; the first is the default one that Open, Watch and Resume use. */
  watchLinks: WatchLink[];
  doneAt: string | null;
  createdAt: string;
};

export const VAULT_LIMITS = { items: 500, title: 200, url: 2000, lengthMin: 1, lengthMax: 1440, note: 300, progressMax: 999, watchLinks: 5, watchLabel: 40 } as const;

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
  | { action: "title"; kind: "MOVIE" | "SERIES"; tmdbId: number; lengthMins: number | null; watchLinks: WatchLink[] }
  | { action: "link"; url: string; lengthMins: number | null; watchLinks: WatchLink[] }
  | { action: "text"; title: string; kind: VaultKind; lengthMins: number | null; watchLinks: WatchLink[] };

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
  const { watchLinks } = item;
  if (item.tmdbId !== null) return { action: "title", kind: item.kind === "SERIES" ? "SERIES" : "MOVIE", tmdbId: item.tmdbId, lengthMins: item.lengthMins, watchLinks };
  if (item.url) return { action: "link", url: item.url, lengthMins: item.lengthMins, watchLinks };
  return { action: "text", title: item.title, kind: item.kind, lengthMins: item.lengthMins, watchLinks };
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
  // What you are in the middle of comes first, whichever way the rest is ordered by date.
  const watchingFirst = (x: VaultItemView, y: VaultItemView) => Number(isWatching(y)) - Number(isWatching(x));
  if (sort === "oldest") return list.sort((x, y) => watchingFirst(x, y) || byNew(y, x));
  if (sort === "shortest") {
    return list.sort((x, y) => {
      if (x.lengthMins === null && y.lengthMins === null) return byNew(x, y);
      if (x.lengthMins === null) return 1;
      if (y.lengthMins === null) return -1;
      return x.lengthMins - y.lengthMins || byNew(x, y);
    });
  }
  return list.sort((x, y) => watchingFirst(x, y) || byNew(x, y));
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

/** Any whitespace (Unicode included) or control character. */
const CONTROL_OR_SPACE = /[\s\u0000-\u001F\u007F-\u009F]/;
const CONTROL = /[\u0000-\u001F\u007F-\u009F]/;
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

/**
 * A watch link as it is stored and opened: the parsed absolute href. The raw text must start with http(s):// (so "https:example.com"
 * is refused), carry no credentials, no whitespace or control characters anywhere (so callers trim pasted text first, on purpose),
 * and fit the URL limit once normalized.
 */
export function normalizeWatchUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  if (!/^https?:\/\//i.test(raw) || CONTROL_OR_SPACE.test(raw)) return null;
  try {
    const url = new URL(raw);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return null;
    return url.href.length <= VAULT_LIMITS.url ? url.href : null;
  } catch {
    return null;
  }
}

export const WATCH_URL_MESSAGE = "Enter a web address that starts with http:// or https://";
const watchUrlSchema = z.string().transform((raw, ctx) => {
  const href = normalizeWatchUrl(raw);
  if (href === null) { ctx.addIssue({ code: "custom", message: WATCH_URL_MESSAGE }); return z.NEVER; }
  return href;
});
const watchLabelSchema = z.string().nullish().transform((value) => (value ?? "").trim()).pipe(
  z.string()
    .max(VAULT_LIMITS.watchLabel, `A label is at most ${VAULT_LIMITS.watchLabel} characters`)
    .refine((label) => !CONTROL.test(label) && !LONE_SURROGATE.test(label), "A label cannot contain control characters"),
).transform((label) => (label === "" ? null : label));
const watchLinkSchema = z.object({ label: watchLabelSchema.optional().transform((label) => label ?? null), url: watchUrlSchema }).strict();

/** The whole list: at most 5, urls normalized, labels trimmed (blank is null), and no URL twice (fragments and queries count). */
export const watchLinksSchema = z.array(watchLinkSchema).max(VAULT_LIMITS.watchLinks, `At most ${VAULT_LIMITS.watchLinks} watch links`)
  .superRefine((links, ctx) => {
    const seen = new Set<string>();
    links.forEach((link, index) => {
      if (seen.has(link.url)) ctx.addIssue({ code: "custom", path: [index, "url"], message: "That link is already in the list" });
      seen.add(link.url);
    });
  });

/** Field text may have pasted whitespace around a URL. Trim at the field boundary before strict validation. */
export function parseWatchLinkDrafts(draft: readonly WatchLink[]) {
  return watchLinksSchema.safeParse(draft.map((link) => ({ ...link, url: link.url.trim() })));
}

/** The sheet compares its own draft with the opening snapshot, even if the live item's links changed. */
export function watchLinksChanged(snapshot: readonly WatchLink[], draft: readonly WatchLink[]): boolean {
  const original = parseWatchLinkDrafts(snapshot);
  const edited = parseWatchLinkDrafts(draft);
  return !original.success || !edited.success || JSON.stringify(original.data) !== JSON.stringify(edited.data);
}

/** What a stored value means; anything that does not parse is no links, so one bad row never breaks the list. */
export function parseStoredWatchLinks(value: unknown): WatchLink[] {
  const parsed = watchLinksSchema.safeParse(value);
  return parsed.success ? parsed.data : [];
}

/** The link that Open, Watch and Resume use. */
export function defaultWatchUrl(item: Pick<VaultItemView, "watchLinks">): string | null {
  return item.watchLinks[0]?.url ?? null;
}

/**
 * Sets or clears the default link (the first). The same rule runs on the server and in the cache, so what is shown now is what is saved.
 * A new address is normalized first; one that is already in the list moves to the front with its own label and the old default is dropped.
 * Throws a ZodError for an address that is not valid.
 */
export function withDefaultLink(links: readonly WatchLink[], url: string | null): WatchLink[] {
  const copy = links.map((link) => ({ ...link }));
  return watchLinksSchema.parse(changeDefault(copy, url === null ? null : watchUrlSchema.parse(url)));
}
function changeDefault(links: WatchLink[], href: string | null): WatchLink[] {
  if (href === null) return links.slice(1);
  const [first, ...rest] = links;
  if (first && first.url === href) return links;
  const existing = rest.find((link) => link.url === href);
  if (existing) return [existing, ...rest.filter((link) => link !== existing)];
  return [{ label: first?.label ?? null, url: href }, ...rest];
}

/** An IMDb title page (imdb.com/title/tt1234567), without its locale or any other page type. */
export function imdbTitleId(url: URL): string | null {
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return null;
  if (!["imdb.com", "www.imdb.com", "m.imdb.com"].includes(url.hostname)) return null;
  return /^\/title\/(tt\d{7,10})(?:\/|$)/.exec(url.pathname)?.[1] ?? null;
}

/** A link goes to the page itself; a TMDB title goes to its TMDB page; a typed title has nowhere to go. */
export function openHref(item: Pick<VaultItemView, "url" | "tmdbId" | "kind">): string | null {
  if (item.url) return item.url;
  if (item.tmdbId !== null && (item.kind === "MOVIE" || item.kind === "SERIES")) {
    return `https://www.themoviedb.org/${item.kind === "MOVIE" ? "movie" : "tv"}/${item.tmdbId}`;
  }
  return null;
}

/**
 * What the card's main link does: Resume (a series being watched, with its place), Watch (another item with a watch link),
 * or Open (the saved page, or the TMDB page). Null when there is nowhere to go.
 */
export function watchButton(item: Pick<VaultItemView, "watchLinks" | "url" | "tmdbId" | "kind" | "startedAt" | "doneAt" | "season" | "episode">):
  { kind: "resume" | "watch" | "open"; label: string; href: string } | null {
  const watch = defaultWatchUrl(item);
  if (watch) {
    if (isWatching(item)) {
      const progress = progressLabel(item);
      return { kind: "resume", label: progress ? `Resume · ${progress}` : "Resume", href: watch };
    }
    return { kind: "watch", label: "Watch", href: watch };
  }
  const href = openHref(item);
  return href ? { kind: "open", label: "Open", href } : null;
}
