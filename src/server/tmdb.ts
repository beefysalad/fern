export type TitleHit = {
  tmdbId: number;
  kind: "MOVIE" | "SERIES";
  title: string;
  year: number | null;
  posterPath: string | null;
};

export class TmdbUnavailableError extends Error {
  constructor(message = "TMDB is unavailable") {
    super(message);
    this.name = "TmdbUnavailableError";
  }
}

type Deps = { fetch?: typeof fetch };

const BASE = "https://api.themoviedb.org/3";
const MAX_RESULTS = 6;
const TIMEOUT_MS = 5000;
const POSTER_RE = /^\/[A-Za-z0-9._-]+$/;

type RawTitle = {
  id?: unknown; media_type?: unknown; title?: unknown; name?: unknown;
  release_date?: unknown; first_air_date?: unknown; poster_path?: unknown;
  runtime?: unknown; episode_run_time?: unknown;
};

// The error never carries the upstream error or the request, so the key cannot leak.
async function request(path: string, deps: Deps | undefined): Promise<unknown> {
  const key = process.env.TMDB_API_KEY;
  if (!key) throw new TmdbUnavailableError();
  try {
    const res = await (deps?.fetch ?? fetch)(`${BASE}${path}`, {
      headers: { Authorization: `Bearer ${key}`, Accept: "application/json" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
    if (!res.ok) throw new TmdbUnavailableError();
    return await res.json();
  } catch (error) {
    if (error instanceof TmdbUnavailableError) throw error;
    throw new TmdbUnavailableError();
  }
}

function toYear(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const match = /^(\d{4})/.exec(value);
  const year = match ? Number(match[1]) : 0;
  return year > 0 ? year : null;
}

function toPoster(value: unknown): string | null {
  return typeof value === "string" && POSTER_RE.test(value) ? value : null;
}

function toHit(raw: RawTitle, kind: "MOVIE" | "SERIES"): TitleHit | null {
  const tmdbId = raw.id;
  const title = kind === "MOVIE" ? raw.title : raw.name;
  if (typeof tmdbId !== "number" || !Number.isInteger(tmdbId) || tmdbId <= 0) return null;
  if (typeof title !== "string" || !title.trim()) return null;
  return {
    tmdbId, kind, title: title.trim(),
    year: toYear(kind === "MOVIE" ? raw.release_date : raw.first_air_date),
    posterPath: toPoster(raw.poster_path),
  };
}

export async function searchTitles(query: string, deps?: Deps): Promise<TitleHit[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  const body = await request(`/search/multi?query=${encodeURIComponent(q)}&include_adult=false`, deps);
  const results = (body as { results?: unknown } | null)?.results;
  if (!Array.isArray(results)) throw new TmdbUnavailableError();
  const hits: TitleHit[] = [];
  for (const raw of results as RawTitle[]) {
    if (hits.length >= MAX_RESULTS) break;
    if (!raw || (raw.media_type !== "movie" && raw.media_type !== "tv")) continue;
    const hit = toHit(raw, raw.media_type === "movie" ? "MOVIE" : "SERIES");
    if (hit) hits.push(hit);
  }
  return hits;
}

export async function getTitleDetails(
  kind: "MOVIE" | "SERIES", tmdbId: number, deps?: Deps,
): Promise<TitleHit & { lengthMins: number | null }> {
  if (!Number.isInteger(tmdbId) || tmdbId <= 0) throw new RangeError("tmdbId must be a positive integer");
  const raw = await request(`/${kind === "MOVIE" ? "movie" : "tv"}/${tmdbId}`, deps) as RawTitle | null;
  const hit = raw && typeof raw === "object" ? toHit(raw, kind) : null;
  if (!hit) throw new TmdbUnavailableError();
  let lengthMins: number | null = null;
  if (kind === "MOVIE") {
    if (typeof raw!.runtime === "number" && Number.isInteger(raw!.runtime) && raw!.runtime > 0) lengthMins = raw!.runtime;
  } else if (Array.isArray(raw!.episode_run_time)) {
    const first = raw!.episode_run_time.find((n): n is number => typeof n === "number" && Number.isInteger(n) && n > 0);
    lengthMins = first ?? null;
  }
  return { ...hit, lengthMins };
}
