import { describe, expect, it, vi } from "vitest";
import {
  VAULT_LIMITS, clipTitle, filterVault, lengthLabel, parseInput, parseLength, posterUrl, readMinutes,
  emptyState, isWatching, matchesSearch, nextUndo, parseProgress, pickOne, progressLabel, restorePatch, sortVault, stepPick, submitPlan, summaryLine, undoAfterDelete, undoPlan, urlKey, latestOnly, youtubeId, type VaultItemView,
  defaultWatchUrl, imdbTitleId, normalizeWatchUrl, openHref, parseStoredWatchLinks, parseWatchLinkDrafts, watchButton, watchLinksChanged, watchLinksSchema, withDefaultLink,
} from "./vault";

const item = (id: string, patch: Partial<VaultItemView> = {}): VaultItemView => ({
  id, kind: "MOVIE", title: id, url: null, sourceHost: null, tmdbId: null,
  year: null, lengthMins: null, posterPath: null, imageUrl: null, note: null, favorite: false, startedAt: null, season: null, episode: null, watchLinks: [], doneAt: null,
  createdAt: "2026-12-08T00:00:00.000Z", ...patch,
});

describe("vault input", () => {
  it("exports the agreed limits", () => {
    expect(VAULT_LIMITS).toEqual({ items: 500, title: 200, url: 2000, lengthMin: 1, lengthMax: 1440, note: 300, progressMax: 999, watchLinks: 5, watchLabel: 40 });
  });
  it("trims input and keeps dotted titles as text", () => {
    expect(parseInput("  ")).toEqual({ type: "empty" });
    for (const title of ["Mr. Robot", "my.notes", "v1.2 notes"]) {
      expect(parseInput(`  ${title}  `)).toEqual({ type: "text", title });
    }
  });
  it("classifies explicit HTTP links and domain/path links", () => {
    expect(parseInput(" youtu.be/abc ")).toEqual({ type: "link", url: "https://youtu.be/abc" });
    expect(parseInput("https://x.com/a")).toEqual({ type: "link", url: "https://x.com/a" });
    expect(parseInput("http://localhost/a")).toEqual({ type: "link", url: "http://localhost/a" });
    expect(parseInput("example.com/")).toEqual({ type: "link", url: "https://example.com/" });
    expect(parseInput("notes about example.com/a")).toEqual({ type: "text", title: "notes about example.com/a" });
    expect(parseInput("ftp://example.com/a")).toEqual({ type: "text", title: "ftp://example.com/a" });
  });
  it("preserves over-limit input so validation can refuse it rather than silently truncate", () => {
    const title = "x".repeat(201);
    expect(parseInput(title)).toEqual({ type: "text", title });
  });
});

describe("vault URL identity", () => {
  it("unifies supported YouTube links while retaining video identity", () => {
    for (const url of ["https://youtu.be/ID?t=10", "https://www.youtube.com/watch?v=ID&t=99", "https://m.youtube.com/watch?v=ID"]) {
      expect(urlKey(url)).toBe("youtube.com/watch?v=ID");
      expect(youtubeId(new URL(url))).toBe("ID");
    }
    expect(urlKey("https://youtube.com/watch?v=one")).not.toBe(urlKey("https://youtube.com/watch?v=two"));
  });
  it("matches exact YouTube hosts and valid video paths only", () => {
    for (const url of ["https://evilyoutube.com/watch?v=ID", "https://youtube.com.attacker.test/watch?v=ID", "https://youtube.com/playlist?list=ID", "https://youtu.be/", "https://youtu.be/ID/extra", "https://youtube.com/watch?v="]) {
      expect(youtubeId(new URL(url))).toBeNull();
      expect(urlKey(url)).not.toBe("youtube.com/watch?v=ID");
    }
  });
  it("drops tracking, fragments, default ports and trailing slash, and sorts query keys", () => {
    expect(urlKey("https://A.com/p/?utm_source=x&b=2&a=1#frag")).toBe("a.com/p?a=1&b=2");
    expect(urlKey("https://A.com:443/p/?utm_medium=x&fbclid=y&gclid=z&a=1")).toBe("a.com/p?a=1");
    expect(urlKey("http://a.com:80/")).toBe("a.com");
    expect(urlKey("https://a.com/p?a=1&a=2&b=3")).toBe("a.com/p?a=1&a=2&b=3");
    expect(urlKey("https://a.com/p?v=1")).not.toBe(urlKey("https://a.com/p?v=2"));
    expect(urlKey("https://a.com:8080/p")).toBe("a.com:8080/p");
  });
  it("rejects normalized keys that exceed the limit after percent encoding", () => {
    expect(urlKey(`https://a.com/?q=${"é".repeat(400)}`)).toBeNull();
  });

  it("returns null for malformed, unsupported, credential-bearing or overlong URLs", () => {
    for (const url of ["bad URL", "javascript:alert(1)", "ftp://a.com/file", "https://user:pw@a.com/p", `https://a.com/${"x".repeat(2000)}`]) {
      expect(urlKey(url)).toBeNull();
    }
  });
});

describe("vault duration and posters", () => {
  it("estimates reading time with a one-minute minimum", () => {
    expect(readMinutes(0)).toBe(1);
    expect(readMinutes(230)).toBe(1);
    expect(readMinutes(231)).toBe(2);
    expect(readMinutes(460)).toBe(2);
  });
  it("only builds posters from safe single-segment paths", () => {
    for (const path of [null, "", "/../x", "/..", "/.", "https://evil.test/x", "//evil.test/x", "/x?y=z", "/x#fragment"]) {
      expect(posterUrl(path, "w185")).toBeNull();
    }
    expect(posterUrl("/abc.jpg", "w342")).toBe("https://image.tmdb.org/t/p/w342/abc.jpg");
    expect(posterUrl("/abc-1_2.jpg", "w185")).toBe("https://image.tmdb.org/t/p/w185/abc-1_2.jpg");
  });
  it("labels runtimes, reading times, episodes and missing lengths", () => {
    expect(lengthLabel(item("a", { lengthMins: 166 }))).toBe("2h 46m");
    expect(lengthLabel(item("a", { lengthMins: 120 }))).toBe("2h");
    expect(lengthLabel(item("a", { kind: "VIDEO", lengthMins: 24 }))).toBe("24 min");
    expect(lengthLabel(item("a", { kind: "ARTICLE", lengthMins: 12 }))).toBe("~12 min read");
    expect(lengthLabel(item("a", { kind: "SERIES", lengthMins: 50 }))).toBe("50 min / ep");
    expect(lengthLabel(item("a"))).toBeNull();
  });
});

describe("vault filtering", () => {
  const rows = [
    item("short", { lengthMins: 20 }), item("long", { lengthMins: 120 }),
    item("unknown", { kind: "VIDEO" }), item("article", { kind: "ARTICLE", lengthMins: 10 }),
    item("finished", { lengthMins: 10, doneAt: "2026-12-08T01:00:00.000Z" }),
  ];
  it("filters by time inclusively and counts unknown lengths for the toggle", () => {
    expect(filterVault(rows, { kind: "all", windowMins: 20, includeUnknown: false })).toEqual({
      shown: [rows[0], rows[3]], hiddenUnknown: 1,
    });
    expect(filterVault(rows, { kind: "all", windowMins: 20, includeUnknown: true })).toEqual({
      shown: [rows[0], rows[2], rows[3]], hiddenUnknown: 1,
    });
  });
  it("applies kind before unknown counts, excludes Finished, preserves order and does not mutate", () => {
    const before = structuredClone(rows);
    expect(filterVault(rows, { kind: "MOVIE", windowMins: 20, includeUnknown: false })).toEqual({ shown: [rows[0]], hiddenUnknown: 0 });
    expect(filterVault(rows, { kind: "all", windowMins: null, includeUnknown: false })).toEqual({ shown: rows.slice(0, 4), hiddenUnknown: 0 });
    expect(filterVault([], { kind: "all", windowMins: 20, includeUnknown: false })).toEqual({ shown: [], hiddenUnknown: 0 });
    expect(rows).toEqual(before);
  });
  it("summarizes the shown count and time window", () => {
    expect(summaryLine(5, 8, 60)).toBe("5 of 8 fit in an hour");
    expect(summaryLine(2, 8, 120)).toBe("2 of 8 fit in 2 hours");
    expect(summaryLine(0, 8, 20)).toBe("0 of 8 fit in 20 minutes");
    expect(summaryLine(1, 8, null)).toBe("1 item in your Vault");
    expect(summaryLine(8, 8, null)).toBe("8 items in your Vault");
  });
});

describe("latestOnly", () => {
  it("ignores an older response when a newer request started", () => {
    const begin = latestOnly();
    const first = begin();
    const second = begin();
    expect(first()).toBe(false);
    expect(second()).toBe(true);
  });

  it("treats a lone request as current", () => {
    const begin = latestOnly();
    expect(begin()()).toBe(true);
  });

  it("can invalidate every request in flight", () => {
    const begin = latestOnly();
    const only = begin();
    begin.cancel();
    expect(only()).toBe(false);
  });
});

describe("undoPlan", () => {
  it("re-creates a TMDB item through its title", () => {
    expect(undoPlan(item("m", { kind: "SERIES", tmdbId: 42, lengthMins: 50, url: "https://x.test/a" })))
      .toEqual({ action: "title", kind: "SERIES", tmdbId: 42, lengthMins: 50, watchLinks: [] });
  });
  it("re-creates a linked item through its url", () => {
    expect(undoPlan(item("v", { kind: "VIDEO", url: "https://x.test/a", lengthMins: null })))
      .toEqual({ action: "link", url: "https://x.test/a", lengthMins: null, watchLinks: [] });
  });
  it("re-creates a typed item through its title and kind", () => {
    expect(undoPlan(item("a", { kind: "ARTICLE", title: "Notes", lengthMins: 7 })))
      .toEqual({ action: "text", title: "Notes", kind: "ARTICLE", lengthMins: 7, watchLinks: [] });
  });
});

describe("parseLength", () => {
  it("treats blank as no length", () => {
    expect(parseLength("")).toEqual({ ok: true, value: null });
    expect(parseLength(" ")).toEqual({ ok: true, value: null });
  });
  it("accepts whole minutes from 1 to 1440", () => {
    expect(parseLength("1")).toEqual({ ok: true, value: 1 });
    expect(parseLength("1440")).toEqual({ ok: true, value: 1440 });
  });
  it.each(["0", "1441", "12.5", "abc", "-5"])("rejects %j", (raw) => {
    expect(parseLength(raw)).toEqual({ ok: false });
  });
});

describe("clipTitle", () => {
  it("collapses whitespace and cuts at the title limit", () => {
    expect(clipTitle("  a \n b  ")).toBe("a b");
    expect(clipTitle("x".repeat(300))).toHaveLength(200);
  });
  it("never leaves half of a surrogate pair at the cut", () => {
    const clipped = clipTitle("x".repeat(199) + "😀");
    expect(clipped).toBe("x".repeat(199));
  });
});

describe("clipTitle control characters", () => {
  it("replaces NUL and other C0 controls with U+FFFD, and still collapses tab and newline", () => {
    expect(clipTitle("Hello\u0000world")).toBe("Hello\uFFFDworld");
    expect(clipTitle("a\u0001b\u001Fc")).toBe("a\uFFFDb\uFFFDc");
    expect(clipTitle("a\tb\nc")).toBe("a b c");
  });
});

describe("submitPlan", () => {
  const hit = { id: 1 };
  it("does nothing for empty input", () => {
    expect(submitPlan(parseInput("  "), { pending: false, hits: [] })).toEqual({ action: "none" });
  });
  it("saves a link at once, even while a search is pending", () => {
    expect(submitPlan(parseInput("https://a.com/x"), { pending: true, hits: [] })).toEqual({ action: "link", url: "https://a.com/x" });
  });
  it("waits while the search for the typed text is pending", () => {
    expect(submitPlan(parseInput("Dune"), { pending: true, hits: [] })).toEqual({ action: "wait" });
    expect(submitPlan(parseInput("Dune"), { pending: true, hits: [hit] })).toEqual({ action: "wait" });
  });
  it("takes the first hit once results are in", () => {
    expect(submitPlan(parseInput("Dune"), { pending: false, hits: [hit, { id: 2 }] })).toEqual({ action: "title", hit });
  });
  it("saves the typed text when there are no hits or search failed", () => {
    expect(submitPlan(parseInput(" Dune "), { pending: false, hits: [] })).toEqual({ action: "text", title: "Dune" });
  });
});

describe("undoAfterDelete", () => {
  it("restores only after the delete in flight has finished", async () => {
    let finish!: (ok: boolean) => void;
    const deleting = new Promise<boolean>((resolve) => { finish = resolve; });
    const restore = vi.fn(async () => true);
    const done = undoAfterDelete(deleting, restore);
    await Promise.resolve();
    expect(restore).not.toHaveBeenCalled();
    finish(true);
    await done;
    expect(restore).toHaveBeenCalledTimes(1);
  });
  it("does not restore when the delete did not go through", async () => {
    const restore = vi.fn(async () => true);
    await undoAfterDelete(Promise.resolve(false), restore);
    await undoAfterDelete(Promise.reject(new Error("x")), restore);
    expect(restore).not.toHaveBeenCalled();
  });
  it("restores at once when no delete is in flight", async () => {
    const restore = vi.fn(async () => true);
    await undoAfterDelete(undefined, restore);
    expect(restore).toHaveBeenCalledTimes(1);
  });
});

describe("undoAfterDelete result", () => {
  it("reports whether the restore went through", async () => {
    expect(await undoAfterDelete(undefined, async () => true)).toBe(true);
    expect(await undoAfterDelete(Promise.resolve(true), async () => false)).toBe(false);
    expect(await undoAfterDelete(undefined, async () => { throw new Error("x"); })).toBe(false);
  });
  it("has nothing left to undo when the delete did not go through", async () => {
    expect(await undoAfterDelete(Promise.resolve(false), async () => false)).toBe(true);
  });
});

describe("nextUndo", () => {
  const a = item("a"), b = item("b");
  it("a failed restore keeps the undo armed with the same item", () => {
    expect(nextUndo(null, a, false)).toBe(a);
    expect(nextUndo(a, a, false)).toBe(a);
  });
  it("a successful restore clears it", () => {
    expect(nextUndo(null, a, true)).toBeNull();
    expect(nextUndo(a, a, true)).toBeNull();
  });
  it("never replaces the undo for a newer delete", () => {
    expect(nextUndo(b, a, true)).toBe(b);
    expect(nextUndo(b, a, false)).toBe(b);
  });
});

describe("emptyState", () => {
  it("says the kind has nothing yet when it has no open items, even with a window set", () => {
    expect(emptyState({ kindOpen: 0, totalOpen: 3, windowMins: 20, plural: "Movies" }).title).toBe("No movies waiting");
    expect(emptyState({ kindOpen: 0, totalOpen: 3, windowMins: null, plural: "Movies" }).title).toBe("No movies waiting");
  });
  it("blames the window only when the kind has items the window excludes", () => {
    expect(emptyState({ kindOpen: 2, totalOpen: 3, windowMins: 20, plural: "Movies" })).toEqual({
      title: "Nothing fits that window", body: "Try a longer window, or save something shorter.",
    });
  });
  it("is all caught up when nothing at all is open", () => {
    expect(emptyState({ kindOpen: 0, totalOpen: 0, windowMins: 20, plural: "Movies" }).title).toBe("All caught up");
  });
});

describe("search, sort and favorites", () => {
  const list = [
    item("a", { title: "Dune: Part Two", kind: "MOVIE", lengthMins: 166, createdAt: "2026-12-01T00:00:00.000Z" }),
    item("b", { title: "Inside a one-person SaaS", kind: "VIDEO", sourceHost: "youtube.com", lengthMins: 18, createdAt: "2026-12-03T00:00:00.000Z", note: "for the weekend" }),
    item("c", { title: "How Stripe builds APIs", kind: "ARTICLE", sourceHost: "stripe.com", createdAt: "2026-12-02T00:00:00.000Z", favorite: true }),
    item("d", { title: "Severance", kind: "SERIES", lengthMins: 48, createdAt: "2026-12-04T00:00:00.000Z", doneAt: "2026-12-05T00:00:00.000Z" }),
  ];
  it("matches every typed word against title, site, note and type, ignoring case", () => {
    expect(matchesSearch(list[0], "dune two")).toBe(true);
    expect(matchesSearch(list[1], "YOUTUBE")).toBe(true);
    expect(matchesSearch(list[1], "weekend")).toBe(true);
    expect(matchesSearch(list[2], "article stripe")).toBe(true);
    expect(matchesSearch(list[0], "dune stripe")).toBe(false);
    expect(matchesSearch(list[0], "   ")).toBe(true);
  });
  it("sorts newest, oldest and shortest (unknown length last)", () => {
    const open = list.slice(0, 3);
    expect(sortVault(open, "newest").map((i) => i.id)).toEqual(["b", "c", "a"]);
    expect(sortVault(open, "oldest").map((i) => i.id)).toEqual(["a", "c", "b"]);
    expect(sortVault(open, "shortest").map((i) => i.id)).toEqual(["b", "a", "c"]);
    expect(open.map((i) => i.id)).toEqual(["a", "b", "c"]); // the input is left alone
  });
  it("filterVault applies search, favorites and sort to open items only", () => {
    const f = { kind: "all" as const, windowMins: null, includeUnknown: false };
    expect(filterVault(list, { ...f, query: "stripe" }).shown.map((i) => i.id)).toEqual(["c"]);
    expect(filterVault(list, { ...f, query: "severance" }).shown).toEqual([]); // finished, so it is not in the open list
    expect(filterVault(list, { ...f, favoritesOnly: true }).shown.map((i) => i.id)).toEqual(["c"]);
    expect(filterVault(list, { ...f, sort: "shortest" }).shown.map((i) => i.id)).toEqual(["b", "a", "c"]);
  });
  it("says why nothing is shown when a search or the favorites filter is the cause", () => {
    const base = { kindOpen: 3, totalOpen: 3, windowMins: null, plural: "items" };
    expect(emptyState({ ...base, query: "zzz" }).title).toBe("Nothing matches that search");
    expect(emptyState({ ...base, favoritesOnly: true }).title).toBe("No favorites here");
  });
});

describe("pickOne and stepPick", () => {
  const xs = [{ id: "a" }, { id: "b" }, { id: "c" }];
  it("picks from the items, avoiding the one just shown when there is a choice", () => {
    expect(pickOne(xs, null, () => 0)?.id).toBe("a");
    expect(pickOne(xs, "a", () => 0)?.id).toBe("b");
    expect(pickOne(xs, "c", () => 0.99)?.id).toBe("b");
    expect(pickOne([xs[0]], "a")?.id).toBe("a");
    expect(pickOne([], null)).toBeNull();
  });
  it("never repeats the previous pick over many draws", () => {
    for (let i = 0; i < 50; i++) expect(pickOne(xs, "b")?.id).not.toBe("b");
  });
  it("moves the highlighted result and stops at both ends", () => {
    expect(stepPick(0, 1, 3)).toBe(1);
    expect(stepPick(2, 1, 3)).toBe(2);
    expect(stepPick(0, -1, 3)).toBe(0);
    expect(stepPick(0, 1, 0)).toBe(0);
  });
  it("Enter saves the highlighted result, the first by default, and falls back to the first if the index is stale", () => {
    const hits = [{ id: 1 }, { id: 2 }, { id: 3 }];
    expect(submitPlan(parseInput("Dune"), { pending: false, hits })).toEqual({ action: "title", hit: hits[0] });
    expect(submitPlan(parseInput("Dune"), { pending: false, hits, pick: 2 })).toEqual({ action: "title", hit: hits[2] });
    expect(submitPlan(parseInput("Dune"), { pending: false, hits, pick: 9 })).toEqual({ action: "title", hit: hits[0] });
  });
});

describe("series progress", () => {
  it("is watching only for a started, unfinished series", () => {
    expect(isWatching({ kind: "SERIES", startedAt: "2026-12-01T00:00:00.000Z", doneAt: null })).toBe(true);
    expect(isWatching({ kind: "SERIES", startedAt: null, doneAt: null })).toBe(false);
    expect(isWatching({ kind: "SERIES", startedAt: "2026-12-01T00:00:00.000Z", doneAt: "2026-12-02T00:00:00.000Z" })).toBe(false);
    expect(isWatching({ kind: "MOVIE", startedAt: "2026-12-01T00:00:00.000Z", doneAt: null })).toBe(false);
  });
  it("labels season and episode", () => {
    expect(progressLabel({ season: 2, episode: 4 })).toBe("S2 · E4");
    expect(progressLabel({ season: 2, episode: null })).toBe("S2");
    expect(progressLabel({ season: null, episode: 7 })).toBe("E7");
    expect(progressLabel({ season: null, episode: null })).toBeNull();
  });
  it("parses progress as a whole number from 1 to 999, or empty", () => {
    expect(parseProgress("")).toEqual({ ok: true, value: null });
    expect(parseProgress(" 12 ")).toEqual({ ok: true, value: 12 });
    for (const bad of ["0", "1000", "-1", "1.5", "x"]) expect(parseProgress(bad)).toEqual({ ok: false });
  });
  it("brings back the note, favorite and progress after a restore, and nothing else", () => {
    expect(restorePatch(item("a"))).toEqual({});
    expect(restorePatch(item("a", { note: "n", favorite: true, startedAt: "2026-12-01T00:00:00.000Z", season: 2, episode: 3 }))).toEqual({ note: "n", favorite: true, watching: true, season: 2, episode: 3 });
  });
});

const link = (url: string, label: string | null = null) => ({ label, url });

describe("watch links", () => {
  it("normalizes to the parsed href and refuses what cannot be opened safely", () => {
    expect(normalizeWatchUrl("https://EXAMPLE.com")).toBe("https://example.com/");
    expect(normalizeWatchUrl("http://a.com/x?y=1#t=2")).toBe("http://a.com/x?y=1#t=2");
    for (const bad of [" https://a.com", "https://a.com ", "\thttps://a.com", "https://a.com\n", "https://a\u00A0b.com/", "https://a.com/\u2003x", "https://a.com/\u2028x", "https://a.com/\u0085x", "https:example.com", "ftp://a.com", "javascript:alert(1)", "//a.com", "a.com/x", "https://u:p@a.com", "https://a.com/a b", "https://a.com/\u0000", "https://", "", 5]) {
      expect(normalizeWatchUrl(bad)).toBeNull();
    }
    expect(normalizeWatchUrl("https://a.com/" + "x".repeat(2000))).toBeNull();
  });
  it("trims labels, turns blank or missing into null, and refuses long or control labels", () => {
    expect(watchLinksSchema.parse([{ url: "https://a.com" }, { label: "  ", url: "https://b.com" }, { label: " Netflix ", url: "https://c.com" }, { label: null, url: "https://d.com" }]))
      .toEqual([link("https://a.com/"), link("https://b.com/"), link("https://c.com/", "Netflix"), link("https://d.com/")]);
    expect(watchLinksSchema.safeParse([{ label: "x".repeat(40), url: "https://a.com" }]).success).toBe(true);
    for (const label of ["x".repeat(41), "a\u0000b", "a\nb", "\uD800", "a\u0085b", "a\u009Bb"]) expect(watchLinksSchema.safeParse([{ label, url: "https://a.com" }]).success).toBe(false);
  });
  it("allows at most 5 links, no repeated URL, and no unknown keys", () => {
    const five = Array.from({ length: 5 }, (_, i) => ({ url: `https://a.com/${i}` }));
    expect(watchLinksSchema.safeParse(five).success).toBe(true);
    expect(watchLinksSchema.safeParse([...five, { url: "https://a.com/6" }]).success).toBe(false);
    expect(watchLinksSchema.safeParse([{ url: "https://a.com/x" }, { url: "https://A.com/x" }]).success).toBe(false);
    // A fragment or query is a different place to watch.
    expect(watchLinksSchema.safeParse([{ url: "https://a.com/x#1" }, { url: "https://a.com/x#2" }, { url: "https://a.com/x?e=2" }]).success).toBe(true);
    expect(watchLinksSchema.safeParse([{ url: "https://a.com", extra: 1 }]).success).toBe(false);
    expect(watchLinksSchema.safeParse("https://a.com").success).toBe(false);
  });
  it("reads a stored value leniently: garbage is no links", () => {
    expect(parseStoredWatchLinks([{ label: null, url: "https://a.com/" }])).toEqual([link("https://a.com/")]);
    for (const bad of [null, undefined, "x", 5, {}, [{ url: 5 }], [{ label: null, url: "javascript:1" }]]) expect(parseStoredWatchLinks(bad)).toEqual([]);
  });
  it("defaultWatchUrl is the first link or null", () => {
    expect(defaultWatchUrl({ watchLinks: [] })).toBeNull();
    expect(defaultWatchUrl({ watchLinks: [link("https://a.com/"), link("https://b.com/")] })).toBe("https://a.com/");
  });
  describe("withDefaultLink", () => {
    const list = [link("https://a.com/", "A"), link("https://b.com/", "B"), link("https://c.com/")];
    it("adds the first link to an empty list with no label", () => {
      expect(withDefaultLink([], "https://a.com")).toEqual([link("https://a.com/")]);
    });
    it("replaces the default and keeps its label and the others", () => {
      expect(withDefaultLink(list, "https://new.com/ep2")).toEqual([link("https://new.com/ep2", "A"), link("https://b.com/", "B"), link("https://c.com/")]);
    });
    it("leaves the list alone when the default is given again, however it is spelled", () => {
      expect(withDefaultLink(list, "https://A.com")).toEqual(list);
    });
    it("promotes an existing secondary link with its own label and drops the old default, however it is spelled", () => {
      expect(withDefaultLink(list, "https://B.com")).toEqual([link("https://b.com/", "B"), link("https://c.com/")]);
    });
    it("clears the default and promotes the next, and clearing nothing stays nothing", () => {
      expect(withDefaultLink(list, null)).toEqual([link("https://b.com/", "B"), link("https://c.com/")]);
      expect(withDefaultLink([], null)).toEqual([]);
    });
    it("refuses to return a list that breaks the rules, whatever it was given", () => {
      const broken = [link("https://a.com/"), link("https://b.com/"), link("https://b.com/")];
      expect(() => withDefaultLink(broken, "https://x.com")).toThrow();
      expect(() => withDefaultLink(broken, null)).toThrow();
    });
    it("throws for an address that is not valid, and never mutates its input", () => {
      expect(() => withDefaultLink(list, "nope")).toThrow();
      const before = JSON.parse(JSON.stringify(list));
      withDefaultLink(list, "https://x.com"); withDefaultLink(list, null); withDefaultLink(list, "https://b.com");
      expect(list).toEqual(before);
    });
  });
  it("finds the id of an IMDb title page and nothing else", () => {
    expect(imdbTitleId(new URL("https://www.imdb.com/title/tt0903747/"))).toBe("tt0903747");
    expect(imdbTitleId(new URL("https://m.imdb.com/title/tt0903747/?ref_=x"))).toBe("tt0903747");
    expect(imdbTitleId(new URL("http://imdb.com/title/tt12345678"))).toBe("tt12345678");
    expect(imdbTitleId(new URL("https://www.imdb.com/title/tt0903747/reviews"))).toBe("tt0903747");
    for (const bad of ["https://www.imdb.com/name/nm0000093/", "https://www.imdb.com/en/title/tt0903747/", "https://notimdb.com/title/tt0903747/", "https://imdb.com.evil.com/title/tt0903747/",
      "https://www.imdb.com/title/tt123/", "https://www.imdb.com/title/tt0903747x", "ftp://www.imdb.com/title/tt0903747/", "https://u:p@www.imdb.com/title/tt0903747/"]) {
      expect(imdbTitleId(new URL(bad))).toBeNull();
    }
  });
  describe("the card's main link", () => {
    const watching = { startedAt: "2026-12-01T00:00:00.000Z" };
    it("is Resume with the place for a series being watched that has a watch link", () => {
      expect(watchButton(item("a", { kind: "SERIES", ...watching, season: 2, episode: 4, watchLinks: [link("https://s.com/ep4")] })))
        .toEqual({ kind: "resume", label: "Resume · S2 · E4", href: "https://s.com/ep4" });
      expect(watchButton(item("a", { kind: "SERIES", ...watching, watchLinks: [link("https://s.com/")] }))).toMatchObject({ kind: "resume", label: "Resume" });
    });
    it("is Watch for anything else with a watch link, even a series not started or a finished one", () => {
      expect(watchButton(item("a", { watchLinks: [link("https://s.com/")] }))).toEqual({ kind: "watch", label: "Watch", href: "https://s.com/" });
      expect(watchButton(item("a", { kind: "SERIES", watchLinks: [link("https://s.com/")] }))).toMatchObject({ kind: "watch" });
      expect(watchButton(item("a", { kind: "SERIES", ...watching, doneAt: "2026-12-02T00:00:00.000Z", watchLinks: [link("https://s.com/")] }))).toMatchObject({ kind: "watch" });
    });
    it("falls back to the saved page, then the TMDB page, then nothing", () => {
      expect(watchButton(item("a", { url: "https://p.com/x" }))).toEqual({ kind: "open", label: "Open", href: "https://p.com/x" });
      expect(watchButton(item("a", { tmdbId: 603 }))).toEqual({ kind: "open", label: "Open", href: "https://www.themoviedb.org/movie/603" });
      expect(watchButton(item("a", { kind: "SERIES", tmdbId: 1399 }))).toMatchObject({ href: "https://www.themoviedb.org/tv/1399" });
      expect(openHref(item("a", { kind: "VIDEO", tmdbId: 5 }))).toBeNull();
      expect(watchButton(item("a"))).toBeNull();
    });
  });
  it("sorts series being watched first for newest and oldest, not for shortest", () => {
    const list = [
      item("new", { createdAt: "2026-12-10T00:00:00.000Z", lengthMins: 10 }),
      item("mid", { createdAt: "2026-12-05T00:00:00.000Z", lengthMins: 50 }),
      item("old-watching", { kind: "SERIES", createdAt: "2026-12-01T00:00:00.000Z", startedAt: "2026-12-02T00:00:00.000Z", lengthMins: 60 }),
    ];
    expect(sortVault(list, "newest").map((i) => i.id)).toEqual(["old-watching", "new", "mid"]);
    expect(sortVault(list, "oldest").map((i) => i.id)).toEqual(["old-watching", "mid", "new"]);
    expect(sortVault(list, "shortest").map((i) => i.id)).toEqual(["new", "mid", "old-watching"]);
  });
  it("undoPlan carries the watch links for every kind of save", () => {
    const watchLinks = [link("https://s.com/", "S")];
    expect(undoPlan(item("a", { tmdbId: 603, watchLinks }))).toMatchObject({ action: "title", watchLinks });
    expect(undoPlan(item("a", { url: "https://x.com/", watchLinks }))).toMatchObject({ action: "link", watchLinks });
    expect(undoPlan(item("a", { watchLinks }))).toMatchObject({ action: "text", watchLinks });
  });
});

describe("edit sheet watch link drafts", () => {
  const snapshot = [link("https://watch.example/episode", "Stream"), link("https://backup.example/")];

  it("keeps watchLinks omitted when only the title is edited and a link changed elsewhere", () => {
    const draft = snapshot.map((entry) => ({ ...entry }));
    const liveItem = item("a", { watchLinks: [link("https://watch.example/next", "Stream"), snapshot[1]] });
    expect(liveItem.watchLinks).not.toEqual(snapshot);
    expect(watchLinksChanged(snapshot, draft)).toBe(false);
    const patch = { title: "New title", ...(watchLinksChanged(snapshot, draft) ? { watchLinks: draft } : {}) };
    expect(patch).toEqual({ title: "New title" });
  });

  it("compares normalized URL and label values, including trimmed pasted text", () => {
    const draft = [link(" https://WATCH.example/episode ", " Stream "), link("https://BACKUP.example", "  ")];
    expect(parseWatchLinkDrafts(draft)).toMatchObject({ success: true, data: snapshot });
    expect(watchLinksChanged(snapshot, draft)).toBe(false);
  });

  it("detects URL, label, order, add and remove changes, and sends the full normalized list when changed", () => {
    for (const draft of [
      [link("https://watch.example/next", "Stream"), snapshot[1]],
      [link(snapshot[0].url, "New label"), snapshot[1]],
      [snapshot[1], snapshot[0]],
      [snapshot[0]],
      [...snapshot, link("https://third.example/")],
      [],
    ]) expect(watchLinksChanged(snapshot, draft)).toBe(true);
    const edited = [link(" HTTPS://BACKUP.example ", " Backup "), link("https://watch.example/next#episode", "Stream")];
    const parsed = parseWatchLinkDrafts(edited);
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    const patch = watchLinksChanged(snapshot, edited) ? { watchLinks: parsed.data } : {};
    expect(patch).toEqual({ watchLinks: [link("https://backup.example/", "Backup"), link("https://watch.example/next#episode", "Stream")] });
  });

  it("reports per-field errors for invalid URLs, invalid labels, duplicates and empty drafts", () => {
    const cases = [
      { draft: [link("https:example.com")], path: [0, "url"] },
      { draft: [link("   ")], path: [0, "url"] },
      { draft: [link("https://example.com", "x".repeat(41))], path: [0, "label"] },
      { draft: [link("https://EXAMPLE.com"), link(" https://example.com/ ")], path: [1, "url"] },
    ];
    for (const { draft, path } of cases) {
      const parsed = parseWatchLinkDrafts(draft);
      expect(parsed.success).toBe(false);
      if (!parsed.success) expect(parsed.error.issues[0].path).toEqual(path);
      expect(watchLinksChanged(snapshot, draft)).toBe(true);
    }
    expect(parseWatchLinkDrafts(Array.from({ length: 6 }, (_, i) => link(`https://example.com/${i}`))).success).toBe(false);
  });
});
