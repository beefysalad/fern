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
  doneAt: string | null;
  createdAt: string;
};

export const VAULT_LIMITS = { items: 500, title: 200, url: 2000, lengthMin: 1, lengthMax: 1440 } as const;

/** How to put a deleted item back: through the intake action that matches how it was saved. */
export type UndoPlan =
  | { action: "title"; kind: "MOVIE" | "SERIES"; tmdbId: number; lengthMins: number | null }
  | { action: "link"; url: string; lengthMins: number | null }
  | { action: "text"; title: string; kind: VaultKind; lengthMins: number | null };

export function undoPlan(item: VaultItemView): UndoPlan {
  if (item.tmdbId !== null) return { action: "title", kind: item.kind === "SERIES" ? "SERIES" : "MOVIE", tmdbId: item.tmdbId, lengthMins: item.lengthMins };
  if (item.url) return { action: "link", url: item.url, lengthMins: item.lengthMins };
  return { action: "text", title: item.title, kind: item.kind, lengthMins: item.lengthMins };
}

type ParsedInput = { type: "empty" } | { type: "link"; url: string } | { type: "text"; title: string };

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
  if (!path || !/^\/[A-Za-z0-9._-]+$/.test(path) || path === "/." || path === "/..") return null;
  return `https://image.tmdb.org/t/p/${size}${path}`;
}

export function lengthLabel(item: Pick<VaultItemView, "kind" | "lengthMins">): string | null {
  const mins = item.lengthMins;
  if (mins === null) return null;
  if (item.kind === "ARTICLE") return `${mins} min read`;
  if (item.kind === "SERIES") return `${mins} min / ep`;
  if (mins < 60) return `${mins} min`;
  const hours = Math.floor(mins / 60), rest = mins % 60;
  return `${hours}h${rest ? ` ${rest}m` : ""}`;
}

export function filterVault(
  items: VaultItemView[],
  f: { kind: "all" | VaultKind; windowMins: number | null; includeUnknown: boolean },
): { shown: VaultItemView[]; hiddenUnknown: number } {
  const candidates = items.filter((item) => item.doneAt === null && (f.kind === "all" || item.kind === f.kind));
  if (f.windowMins === null) return { shown: candidates, hiddenUnknown: 0 };
  const windowMins = f.windowMins;
  // Count items hidden by default, even while included, for a stable toggle label.
  const hiddenUnknown = candidates.filter((item) => item.lengthMins === null).length;
  const shown = candidates.filter((item) => item.lengthMins === null ? f.includeUnknown : item.lengthMins <= windowMins);
  return { shown, hiddenUnknown };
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
