import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeUser, resetDb, testDb } from "@/test/db";

vi.mock("@/lib/db", async () => ({ db: (await import("@/test/db")).testDb }));
import { intakeLink, intakeText, intakeTitle } from "./vault-intake";
import { takeQuota } from "./vault-quota";
import { InvalidUrlError, type LinkPreview } from "./link-preview";

beforeEach(resetDb);

const preview = (over: Partial<LinkPreview> = {}): LinkPreview => ({
  kind: "ARTICLE", url: "https://example.com/a", urlKey: "example.com/a", title: "An article",
  sourceHost: "example.com", imageUrl: null, lengthMins: 4, ...over,
});
const details = { tmdbId: 603, kind: "MOVIE" as const, title: "The Matrix", year: 1999, posterPath: "/p.jpg", lengthMins: 136 };

describe("intakeLink", () => {
  it("saves a YouTube link as VIDEO with the title and lengthMins null", async () => {
    const { id } = await makeUser();
    const url = "https://www.youtube.com/watch?v=abcdefghijk";
    const fetchPreview = vi.fn(async () => preview({ kind: "VIDEO", url, urlKey: "youtube.com/watch?v=abcdefghijk", title: "A video", sourceHost: "www.youtube.com", lengthMins: null, imageUrl: "https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg" }));
    const res = await intakeLink(id, url, { preview: fetchPreview });
    expect(res.status).toBe("created");
    if (res.status !== "created") return;
    expect(res.item).toMatchObject({ kind: "VIDEO", title: "A video", lengthMins: null, url });
  });

  it("a link whose preview fails still saves with the host as title", async () => {
    const { id } = await makeUser();
    // previewLink itself swallows failures and returns the host as title; mimic that.
    const res = await intakeLink(id, "https://example.com/x", { preview: async (url) => preview({ url, urlKey: "example.com/x", title: "example.com", lengthMins: null }) });
    expect(res.status).toBe("created");
    if (res.status === "created") expect(res.item.title).toBe("example.com");
  });

  it("the same link twice returns duplicate without a second outbound call", async () => {
    const { id } = await makeUser();
    const fetchPreview = vi.fn(async () => preview());
    await intakeLink(id, "https://example.com/a", { preview: fetchPreview });
    const again = await intakeLink(id, "https://example.com/a?utm_source=x", { preview: fetchPreview });
    expect(again.status).toBe("duplicate");
    expect(fetchPreview).toHaveBeenCalledTimes(1);
    expect(await testDb.vaultItem.count({ where: { userId: id } })).toBe(1);
  });

  it("a fetched title with NUL saves with U+FFFD instead of failing", async () => {
    const { id } = await makeUser();
    const res = await intakeLink(id, "https://example.com/a", { preview: async () => preview({ title: "Hello\u0000world" }) });
    expect(res.status).toBe("created");
    if (res.status === "created") expect(res.item.title).toBe("Hello\uFFFDworld");
  });

  it("an unparsable URL returns invalid and saves nothing", async () => {
    const { id } = await makeUser();
    const fetchPreview = vi.fn();
    expect(await intakeLink(id, "not a url", { preview: fetchPreview })).toEqual({ status: "invalid" });
    expect(await intakeLink(id, "x".repeat(2001), { preview: fetchPreview })).toEqual({ status: "invalid" });
    expect(await intakeLink(id, 5 as unknown as string, { preview: fetchPreview })).toEqual({ status: "invalid" });
    expect(fetchPreview).not.toHaveBeenCalled();
    expect(await testDb.vaultItem.count()).toBe(0);
  });

  it("a thrown InvalidUrlError from the preview returns invalid and saves nothing", async () => {
    const { id } = await makeUser();
    const res = await intakeLink(id, "https://example.com/a", { preview: async () => { throw new InvalidUrlError(); } });
    expect(res).toEqual({ status: "invalid" });
    expect(await testDb.vaultItem.count()).toBe(0);
  });

  it("an unrelated error that happens to say Invalid URL is not swallowed", async () => {
    const { id } = await makeUser();
    await expect(intakeLink(id, "https://example.com/a", { preview: async () => { throw new Error("Invalid URL"); } })).rejects.toThrow("Invalid URL");
  });

  it("clips an over-long preview title instead of failing", async () => {
    const { id } = await makeUser();
    const res = await intakeLink(id, "https://example.com/a", { preview: async () => preview({ title: "t".repeat(300) }) });
    expect(res.status).toBe("created");
    if (res.status === "created") expect(res.item.title).toHaveLength(200);
  });

  it("a match that vanishes after the duplicate check goes through the full save, never a placeholder", async () => {
    const { id } = await makeUser();
    const fetchPreview = vi.fn(async () => preview());
    const duplicate = vi.fn(async () => null);
    const res = await intakeLink(id, "https://example.com/a", { preview: fetchPreview, duplicate });
    expect(duplicate).toHaveBeenCalledWith(id, { urlKey: "example.com/a" });
    expect(res.status).toBe("created");
    expect(fetchPreview).toHaveBeenCalledTimes(1);
    expect(await testDb.vaultItem.findMany({ where: { userId: id }, select: { title: true } })).toEqual([{ title: "An article" }]);
  });

  it("a full Vault returns full without any outbound call", async () => {
    const { id } = await makeUser();
    await testDb.vaultItem.createMany({ data: Array.from({ length: 500 }, (_, i) => ({ userId: id, kind: "MOVIE" as const, title: `t${i}` })) });
    const fetchPreview = vi.fn();
    expect(await intakeLink(id, "https://example.com/a", { preview: fetchPreview })).toEqual({ status: "full" });
    expect(fetchPreview).not.toHaveBeenCalled();
  });

  it("a limited user gets limited and no outbound call is made", async () => {
    const { id } = await makeUser();
    for (let i = 0; i < 20; i++) await takeQuota(id, "preview");
    const fetchPreview = vi.fn();
    expect(await intakeLink(id, "https://example.com/a", { preview: fetchPreview })).toEqual({ status: "limited" });
    expect(fetchPreview).not.toHaveBeenCalled();
    expect(await testDb.vaultItem.count()).toBe(0);
  });
});

describe("intakeTitle", () => {
  it("stores posterPath, year and runtime from details", async () => {
    const { id } = await makeUser();
    const res = await intakeTitle(id, { kind: "MOVIE", tmdbId: 603 }, { details: async () => details });
    expect(res.status).toBe("created");
    if (res.status === "created") expect(res.item).toMatchObject({ kind: "MOVIE", title: "The Matrix", tmdbId: 603, year: 1999, lengthMins: 136, posterPath: "/p.jpg" });
  });

  it("with TMDB down returns unavailable and saves nothing", async () => {
    const { id } = await makeUser();
    const res = await intakeTitle(id, { kind: "MOVIE", tmdbId: 603 }, { details: async () => { throw new Error("down"); } });
    expect(res).toEqual({ status: "unavailable" });
    expect(await testDb.vaultItem.count()).toBe(0);
  });

  it("rejects a non-integer id without calling TMDB", async () => {
    const { id } = await makeUser();
    const d = vi.fn();
    expect(await intakeTitle(id, { kind: "MOVIE", tmdbId: 1.5 }, { details: d })).toEqual({ status: "unavailable" });
    expect(d).not.toHaveBeenCalled();
  });

  it("a duplicate returns without calling TMDB", async () => {
    const { id } = await makeUser();
    const d = vi.fn(async () => details);
    await intakeTitle(id, { kind: "MOVIE", tmdbId: 603 }, { details: d });
    expect((await intakeTitle(id, { kind: "MOVIE", tmdbId: 603 }, { details: d })).status).toBe("duplicate");
    expect(d).toHaveBeenCalledTimes(1);
  });

  it("clips an over-long TMDB title instead of failing", async () => {
    const { id } = await makeUser();
    const res = await intakeTitle(id, { kind: "MOVIE", tmdbId: 603 }, { details: async () => ({ ...details, title: "M".repeat(300) }) });
    expect(res.status).toBe("created");
    if (res.status === "created") expect(res.item.title).toBe("M".repeat(200));
  });

  it("a duplicate found by the check is returned as is, with nothing created", async () => {
    const { id } = await makeUser();
    const first = await intakeTitle(id, { kind: "MOVIE", tmdbId: 603 }, { details: async () => details });
    const d = vi.fn(async () => details);
    const again = await intakeTitle(id, { kind: "MOVIE", tmdbId: 603 }, { details: d });
    expect(again).toEqual({ status: "duplicate", item: first.status === "created" ? first.item : null, restored: false });
    expect(d).not.toHaveBeenCalled();
    expect(await testDb.vaultItem.count({ where: { userId: id } })).toBe(1);
  });

  it("a match that vanishes after the duplicate check is saved with real details, never as \"Title\"", async () => {
    const { id } = await makeUser();
    const d = vi.fn(async () => details);
    const duplicate = vi.fn(async () => null);
    const res = await intakeTitle(id, { kind: "MOVIE", tmdbId: 603 }, { details: d, duplicate });
    expect(duplicate).toHaveBeenCalledWith(id, { kind: "MOVIE", tmdbId: 603 });
    expect(res.status).toBe("created");
    expect(d).toHaveBeenCalledTimes(1);
    expect(await testDb.vaultItem.findMany({ where: { userId: id }, select: { title: true, posterPath: true } })).toEqual([{ title: "The Matrix", posterPath: "/p.jpg" }]);
  });

  it("details the Vault cannot store are normalized to null and the title still saves", async () => {
    const cases: [number, string | null][] = [[1441, "/.."], [0, "/a/b.jpg"], [-3, "/."], [12.5, null]];
    for (const [i, [lengthMins, posterPath]] of cases.entries()) {
      const { id } = await makeUser();
      const res = await intakeTitle(id, { kind: "MOVIE", tmdbId: 42 + i }, { details: async () => ({ ...details, tmdbId: 42 + i, title: "Long movie", lengthMins, posterPath }) });
      expect(res.status).toBe("created");
      if (res.status === "created") expect(res.item).toMatchObject({ title: "Long movie", lengthMins: null, posterPath: null });
    }
  });

  it("any other validation failure on the TMDB path is a typed result, never a thrown error", async () => {
    const { id } = await makeUser();
    const res = await intakeTitle(id, { kind: "MOVIE", tmdbId: 603 }, { details: async () => ({ ...details, title: "  ", year: 12345 }) });
    expect(res).toEqual({ status: "unavailable" });
    expect(await testDb.vaultItem.count()).toBe(0);
  });

  it("a limited user gets limited and no outbound call is made", async () => {
    const { id } = await makeUser();
    for (let i = 0; i < 30; i++) await takeQuota(id, "tmdb");
    const d = vi.fn();
    expect(await intakeTitle(id, { kind: "MOVIE", tmdbId: 603 }, { details: d })).toEqual({ status: "limited" });
    expect(d).not.toHaveBeenCalled();
  });
});

describe("intakeText", () => {
  it("trims, rejects empty and 201-char titles, saves MOVIE with no poster", async () => {
    const { id } = await makeUser();
    expect(await intakeText(id, "   ")).toEqual({ status: "invalid" });
    expect(await intakeText(id, "x".repeat(201))).toEqual({ status: "invalid" });
    expect(await intakeText(id, 7 as unknown as string)).toEqual({ status: "invalid" });
    expect(await intakeText(id, "Du\u0000ne")).toEqual({ status: "invalid" });
    const res = await intakeText(id, "  Dune  ");
    expect(res.status).toBe("created");
    if (res.status === "created") expect(res.item).toMatchObject({ kind: "MOVIE", title: "Dune", posterPath: null, tmdbId: null });
    expect(await testDb.vaultItem.count({ where: { userId: id } })).toBe(1);
  });
});
