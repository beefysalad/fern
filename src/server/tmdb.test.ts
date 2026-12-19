import { afterEach, describe, expect, it, vi } from "vitest";
import { findByImdbId, getTitleDetails, searchTitles, TmdbUnavailableError } from "./tmdb";

const KEY = "secret-token-abc123";
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const stub = (res: Response | (() => Response)) =>
  vi.fn(async () => (typeof res === "function" ? res() : res)) as unknown as typeof fetch & ReturnType<typeof vi.fn>;

afterEach(() => vi.unstubAllEnvs());

describe("searchTitles", () => {
  it("drops person results and keeps movie and tv", async () => {
    vi.stubEnv("TMDB_API_KEY", KEY);
    const f = stub(json({ results: [
      { media_type: "person", id: 1, name: "Someone" },
      { media_type: "movie", id: 2, title: "Heat", release_date: "1995-12-15", poster_path: "/heat.jpg" },
      { media_type: "tv", id: 3, name: "Lost", first_air_date: "2004-09-22", poster_path: "/lost.jpg" },
    ] }));
    const hits = await searchTitles("heat", { fetch: f });
    expect(hits.map((h) => [h.kind, h.tmdbId])).toEqual([["MOVIE", 2], ["SERIES", 3]]);
    const [url, init] = (f as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls[0];
    expect(url).toContain("https://api.themoviedb.org/3/search/multi");
    expect((init.headers as Record<string, string>).Authorization).toBe(`Bearer ${KEY}`);
  });

  it("keeps at most 6 results", async () => {
    vi.stubEnv("TMDB_API_KEY", KEY);
    const results = Array.from({ length: 10 }, (_, i) => ({ media_type: "movie", id: i + 1, title: `M${i}` }));
    expect(await searchTitles("movie", { fetch: stub(json({ results })) })).toHaveLength(6);
  });

  it("uses the first_air_date year for tv and release_date for movies, null when missing", async () => {
    vi.stubEnv("TMDB_API_KEY", KEY);
    const hits = await searchTitles("xx", { fetch: stub(json({ results: [
      { media_type: "movie", id: 1, title: "A", release_date: "1999-03-31" },
      { media_type: "tv", id: 2, name: "B", first_air_date: "2011-04-17", release_date: "1800-01-01" },
      { media_type: "movie", id: 3, title: "C", release_date: "" },
      { media_type: "tv", id: 4, name: "D" },
    ] })) });
    expect(hits.map((h) => h.year)).toEqual([1999, 2011, null, null]);
  });

  it("a hit with no poster has posterPath null, and an unsafe poster path is dropped to null", async () => {
    vi.stubEnv("TMDB_API_KEY", KEY);
    const hits = await searchTitles("xx", { fetch: stub(json({ results: [
      { media_type: "movie", id: 1, title: "A", poster_path: null },
      { media_type: "movie", id: 2, title: "B", poster_path: "/ok-1_a.b.jpg" },
      { media_type: "movie", id: 3, title: "C", poster_path: "/a/b.jpg" },
      { media_type: "movie", id: 4, title: "D", poster_path: "https://evil.example/x.jpg" },
      { media_type: "movie", id: 5, title: "E", poster_path: "/x.jpg?y=1" },
    ] })) });
    expect(hits.map((h) => h.posterPath)).toEqual([null, "/ok-1_a.b.jpg", null, null, null]);
  });

  it("search hits drop the dot-only poster paths the Vault refuses", async () => {
    vi.stubEnv("TMDB_API_KEY", KEY);
    const hits = await searchTitles("xx", { fetch: stub(json({ results: [
      { media_type: "movie", id: 1, title: "A", poster_path: "/.." },
      { media_type: "tv", id: 2, name: "B", poster_path: "/." },
    ] })) });
    expect(hits.map((h) => h.posterPath)).toEqual([null, null]);
  });

  it("a query shorter than 2 chars sends no request", async () => {
    vi.stubEnv("TMDB_API_KEY", KEY);
    const f = stub(json({ results: [] }));
    expect(await searchTitles("a", { fetch: f })).toEqual([]);
    expect(await searchTitles(" a ", { fetch: f })).toEqual([]);
    expect(f).not.toHaveBeenCalled();
  });

  it("a missing key throws TmdbUnavailableError and sends no request", async () => {
    vi.stubEnv("TMDB_API_KEY", "");
    const f = stub(json({ results: [] }));
    await expect(searchTitles("heat", { fetch: f })).rejects.toBeInstanceOf(TmdbUnavailableError);
    expect(f).not.toHaveBeenCalled();
  });

  it("HTTP 500 and network errors throw TmdbUnavailableError without leaking the key", async () => {
    vi.stubEnv("TMDB_API_KEY", KEY);
    const err = await searchTitles("heat", { fetch: stub(json({}, 500)) }).catch((e) => e);
    expect(err).toBeInstanceOf(TmdbUnavailableError);
    expect(String(err.message)).not.toContain(KEY);
    const boom = (async () => { throw new Error(`connect failed with ${KEY}`); }) as unknown as typeof fetch;
    const err2 = await searchTitles("heat", { fetch: boom }).catch((e) => e);
    expect(err2).toBeInstanceOf(TmdbUnavailableError);
    expect(String(err2.message)).not.toContain(KEY);
    expect(String(err2.cause ?? "")).not.toContain(KEY);
  });

  it("a malformed body throws TmdbUnavailableError", async () => {
    vi.stubEnv("TMDB_API_KEY", KEY);
    await expect(searchTitles("heat", { fetch: stub(json({ nope: true })) })).rejects.toBeInstanceOf(TmdbUnavailableError);
  });
});

describe("getTitleDetails", () => {
  it("rejects non-integer and non-positive ids before any request", async () => {
    vi.stubEnv("TMDB_API_KEY", KEY);
    const f = stub(json({}));
    for (const id of [0, -1, 1.5, NaN, Infinity]) {
      await expect(getTitleDetails("MOVIE", id, { fetch: f })).rejects.toThrow();
    }
    expect(f).not.toHaveBeenCalled();
  });

  it("maps a movie runtime, and runtime 0 or missing becomes null", async () => {
    vi.stubEnv("TMDB_API_KEY", KEY);
    const f = stub(json({ id: 7, title: "Heat", release_date: "1995-12-15", poster_path: "/h.jpg", runtime: 170 }));
    expect(await getTitleDetails("MOVIE", 7, { fetch: f })).toEqual({
      tmdbId: 7, kind: "MOVIE", title: "Heat", year: 1995, posterPath: "/h.jpg", lengthMins: 170,
    });
    expect((f as unknown as { mock: { calls: [string][] } }).mock.calls[0][0]).toContain("/3/movie/7");
    expect((await getTitleDetails("MOVIE", 7, { fetch: stub(json({ id: 7, title: "X", runtime: 0 })) })).lengthMins).toBeNull();
    expect((await getTitleDetails("MOVIE", 7, { fetch: stub(json({ id: 7, title: "X" })) })).lengthMins).toBeNull();
  });

  it("series uses the first positive episode_run_time", async () => {
    vi.stubEnv("TMDB_API_KEY", KEY);
    const f = stub(json({ id: 9, name: "Lost", first_air_date: "2004-09-22", episode_run_time: [0, 42, 60] }));
    const d = await getTitleDetails("SERIES", 9, { fetch: f });
    expect(d).toMatchObject({ kind: "SERIES", title: "Lost", year: 2004, lengthMins: 42 });
    expect((f as unknown as { mock: { calls: [string][] } }).mock.calls[0][0]).toContain("/3/tv/9");
    expect((await getTitleDetails("SERIES", 9, { fetch: stub(json({ id: 9, name: "L", episode_run_time: [] })) })).lengthMins).toBeNull();
  });

  it("a runtime the Vault cannot store becomes null, and the rest of the title still comes through", async () => {
    vi.stubEnv("TMDB_API_KEY", KEY);
    for (const runtime of [1441, 0, -3, 12.5]) {
      const d = await getTitleDetails("MOVIE", 42, { fetch: stub(json({ id: 42, title: "Long movie", runtime })) });
      expect(d).toMatchObject({ tmdbId: 42, title: "Long movie", lengthMins: null });
    }
    expect((await getTitleDetails("MOVIE", 42, { fetch: stub(json({ id: 42, title: "M", runtime: 1440 })) })).lengthMins).toBe(1440);
    const series = await getTitleDetails("SERIES", 9, { fetch: stub(json({ id: 9, name: "S", episode_run_time: [1441, 12.5, 45] })) });
    expect(series.lengthMins).toBe(45);
  });

  it("a poster path the Vault cannot store becomes null in details", async () => {
    vi.stubEnv("TMDB_API_KEY", KEY);
    for (const poster_path of ["/..", "/.", "/a/b.jpg"]) {
      const d = await getTitleDetails("MOVIE", 42, { fetch: stub(json({ id: 42, title: "M", poster_path })) });
      expect(d.posterPath).toBeNull();
    }
  });

  it("upstream failure throws TmdbUnavailableError", async () => {
    vi.stubEnv("TMDB_API_KEY", KEY);
    await expect(getTitleDetails("MOVIE", 7, { fetch: stub(json({}, 404)) })).rejects.toBeInstanceOf(TmdbUnavailableError);
    vi.stubEnv("TMDB_API_KEY", "");
    await expect(getTitleDetails("MOVIE", 7, { fetch: stub(json({})) })).rejects.toBeInstanceOf(TmdbUnavailableError);
  });
});

describe("findByImdbId", () => {
  it("requests the IMDb find endpoint and prefers the first movie to other results", async () => {
    vi.stubEnv("TMDB_API_KEY", KEY);
    const f = stub(json({
      movie_results: [
        { id: 603, title: "The Matrix", release_date: "1999-03-31", poster_path: "/p.jpg" },
        { id: 604, title: "Another movie" },
      ],
      tv_results: [{ id: 20, name: "A series" }],
    }));
    expect(await findByImdbId("tt0133093", { fetch: f })).toEqual({
      tmdbId: 603, kind: "MOVIE", title: "The Matrix", year: 1999, posterPath: "/p.jpg",
    });
    expect(f).toHaveBeenCalledWith("https://api.themoviedb.org/3/find/tt0133093?external_source=imdb_id", expect.objectContaining({
      headers: { Authorization: `Bearer ${KEY}`, Accept: "application/json" },
    }));
  });

  it("returns the first TV result when there are no movies", async () => {
    vi.stubEnv("TMDB_API_KEY", KEY);
    const f = stub(json({
      movie_results: [],
      tv_results: [
        { id: 9, name: "Lost", first_air_date: "2004-09-22", poster_path: "/lost.jpg" },
        { id: 10, name: "Other" },
      ],
    }));
    expect(await findByImdbId("tt0411008", { fetch: f })).toEqual({
      tmdbId: 9, kind: "SERIES", title: "Lost", year: 2004, posterPath: "/lost.jpg",
    });
  });

  it("returns null for no movie or TV match, ignoring episodes and people", async () => {
    vi.stubEnv("TMDB_API_KEY", KEY);
    expect(await findByImdbId("tt1234567", { fetch: stub(json({
      movie_results: [], tv_results: [], tv_episode_results: [{ id: 3 }], person_results: [{ id: 4 }],
    })) })).toBeNull();
  });

  it("throws TmdbUnavailableError on upstream failure or malformed results", async () => {
    vi.stubEnv("TMDB_API_KEY", KEY);
    for (const res of [json({}, 503), json({}), json({ movie_results: [null], tv_results: [] })]) {
      await expect(findByImdbId("tt1234567", { fetch: stub(res) })).rejects.toBeInstanceOf(TmdbUnavailableError);
    }
  });
});
