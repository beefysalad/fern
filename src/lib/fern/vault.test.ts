import { describe, expect, it, vi } from "vitest";
import {
  VAULT_LIMITS, clipTitle, filterVault, lengthLabel, parseInput, parseLength, posterUrl, readMinutes,
  emptyState, nextUndo, submitPlan, summaryLine, undoAfterDelete, undoPlan, urlKey, latestOnly, youtubeId, type VaultItemView,
} from "./vault";

const item = (id: string, patch: Partial<VaultItemView> = {}): VaultItemView => ({
  id, kind: "MOVIE", title: id, url: null, sourceHost: null, tmdbId: null,
  year: null, lengthMins: null, posterPath: null, imageUrl: null, doneAt: null,
  createdAt: "2026-12-08T00:00:00.000Z", ...patch,
});

describe("vault input", () => {
  it("exports the agreed limits", () => {
    expect(VAULT_LIMITS).toEqual({ items: 500, title: 200, url: 2000, lengthMin: 1, lengthMax: 1440 });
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
    expect(lengthLabel(item("a", { kind: "ARTICLE", lengthMins: 12 }))).toBe("12 min read");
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
      .toEqual({ action: "title", kind: "SERIES", tmdbId: 42, lengthMins: 50 });
  });
  it("re-creates a linked item through its url", () => {
    expect(undoPlan(item("v", { kind: "VIDEO", url: "https://x.test/a", lengthMins: null })))
      .toEqual({ action: "link", url: "https://x.test/a", lengthMins: null });
  });
  it("re-creates a typed item through its title and kind", () => {
    expect(undoPlan(item("a", { kind: "ARTICLE", title: "Notes", lengthMins: 7 })))
      .toEqual({ action: "text", title: "Notes", kind: "ARTICLE", lengthMins: 7 });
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
