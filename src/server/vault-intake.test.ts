import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeUser, resetDb, testDb } from "@/test/db";

vi.mock("@/lib/db", async () => ({ db: (await import("@/test/db")).testDb }));
import { intakeLink, intakeText, intakeTitle } from "./vault-intake";
import { takeQuota } from "./vault-quota";
import type { LinkPreview } from "./link-preview";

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

  it("an unparsable URL returns invalid and saves nothing", async () => {
    const { id } = await makeUser();
    const fetchPreview = vi.fn();
    expect(await intakeLink(id, "not a url", { preview: fetchPreview })).toEqual({ status: "invalid" });
    expect(await intakeLink(id, "x".repeat(2001), { preview: fetchPreview })).toEqual({ status: "invalid" });
    expect(await intakeLink(id, 5 as unknown as string, { preview: fetchPreview })).toEqual({ status: "invalid" });
    expect(fetchPreview).not.toHaveBeenCalled();
    expect(await testDb.vaultItem.count()).toBe(0);
  });

  it("a thrown Invalid URL from the preview returns invalid and saves nothing", async () => {
    const { id } = await makeUser();
    const res = await intakeLink(id, "https://example.com/a", { preview: async () => { throw new Error("Invalid URL"); } });
    expect(res).toEqual({ status: "invalid" });
    expect(await testDb.vaultItem.count()).toBe(0);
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
    const res = await intakeText(id, "  Dune  ");
    expect(res.status).toBe("created");
    if (res.status === "created") expect(res.item).toMatchObject({ kind: "MOVIE", title: "Dune", posterPath: null, tmdbId: null });
    expect(await testDb.vaultItem.count({ where: { userId: id } })).toBe(1);
  });
});
