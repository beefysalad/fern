import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeUser, resetDb, testDb } from "@/test/db";
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";

vi.mock("@/lib/db", async () => ({ db: (await import("@/test/db")).testDb }));
import {
  createVaultItem, deleteVaultItem, findOrRestoreVaultDuplicate, listVault, setDefaultWatchLink, setVaultDone, updateVaultItem,
  VaultKindLockedError, VaultNotFoundError, type CreateVaultInput,
} from "./vault";

beforeEach(resetDb);

describe("vault: database constraints", () => {
  it("rejects lengthMins of 0, -5 and 1441 but accepts null and 1440", async () => {
    const { id: userId } = await makeUser();
    for (const lengthMins of [0, -5, 1441]) {
      await expect(testDb.vaultItem.create({
        data: { userId, kind: "MOVIE", title: "A movie", lengthMins },
      })).rejects.toThrow(/VaultItem_lengthMins_range_check/);
    }
    for (const lengthMins of [null, 1440]) {
      const item = await testDb.vaultItem.create({
        data: { userId, kind: "MOVIE", title: "A movie", lengthMins },
      });
      expect(item.lengthMins).toBe(lengthMins);
    }
    expect(await testDb.vaultItem.count({ where: { userId } })).toBe(2);
  });

  it("rejects titles of 0 and 201 chars by CHECK but accepts 1 and 200 chars", async () => {
    const { id: userId } = await makeUser();
    for (const title of ["", "x".repeat(201)]) {
      await expect(testDb.vaultItem.create({
        data: { userId, kind: "MOVIE", title },
      })).rejects.toThrow(/VaultItem_title_length_check/);
    }
    for (const title of ["x", "x".repeat(200)]) {
      const item = await testDb.vaultItem.create({
        data: { userId, kind: "MOVIE", title },
      });
      expect(item.title).toBe(title);
    }
    expect(await testDb.vaultItem.count({ where: { userId } })).toBe(2);
  });
});

describe("vault: unique constraints", () => {
  it("enforces owner/kind/TMDB and owner/URL keys, while nulls never conflict", async () => {
    const { id: userId } = await makeUser(), { id: other } = await makeUser();
    const data = { userId, kind: "MOVIE" as const, title: "Movie", tmdbId: 42 };
    await testDb.vaultItem.create({ data });
    await expect(testDb.vaultItem.create({ data })).rejects.toThrow(/userId.*kind.*tmdbId/);
    await testDb.vaultItem.create({ data: { ...data, kind: "SERIES" } });
    await testDb.vaultItem.create({ data: { ...data, userId: other } });
    const link = { userId, kind: "ARTICLE" as const, title: "Article", url: "https://a.com/", urlKey: "a.com" };
    await testDb.vaultItem.create({ data: link });
    await expect(testDb.vaultItem.create({ data: { ...link, kind: "VIDEO" } })).rejects.toThrow(/userId.*urlKey/);
    await testDb.vaultItem.create({ data: { ...link, userId: other } });
    for (let i = 0; i < 2; i++) {
      await testDb.vaultItem.create({ data: { userId, kind: "MOVIE", title: "Manual", tmdbId: null, urlKey: null } });
    }
    expect(await testDb.vaultItem.count()).toBe(7);
  });
});

const movie = { kind: "MOVIE" as const, title: "A movie", tmdbId: 42 };
async function added(userId: string, input: CreateVaultInput = movie) {
  const result = await createVaultItem(userId, input);
  if (result.status !== "created") throw new Error("Expected a newly created fixture");
  return result.item;
}
async function fill(userId: string, count: number, finished = false) {
  await testDb.vaultItem.createMany({ data: Array.from({ length: count }, (_, i) => ({
    userId, kind: "MOVIE", title: `Seed ${i}`, doneAt: finished ? new Date("2026-12-08T00:00:00Z") : null,
  })) });
}

describe("vault: server functions", () => {
  it("another user's id is not found for set done, update, delete and changes nothing", async () => {
    const { id: a } = await makeUser(), { id: b } = await makeUser();
    const secret = await added(b);
    for (const id of [secret.id, "missing"]) {
      await expect(setVaultDone(a, id, true)).rejects.toThrow(VaultNotFoundError);
      await expect(updateVaultItem(a, id, { title: "Changed" })).rejects.toThrow(VaultNotFoundError);
      await expect(deleteVaultItem(a, id)).rejects.toThrow(VaultNotFoundError);
    }
    expect(await listVault(a)).toEqual([]);
    expect(await listVault(b)).toEqual([secret]);
  });
  it("listVault returns only my items, newest first, with ISO dates", async () => {
    const { id: userId } = await makeUser(), { id: other } = await makeUser();
    const old = await added(userId);
    await testDb.vaultItem.update({ where: { id: old.id }, data: { createdAt: new Date("2020-01-01T00:00:00Z") } });
    const recent = await added(userId, { ...movie, tmdbId: 43 });
    await added(other);
    const rows = await listVault(userId);
    expect(rows.map((r) => r.id)).toEqual([recent.id, old.id]);
    expect(rows[1].createdAt).toBe("2020-01-01T00:00:00.000Z");
    expect(rows[0]).not.toHaveProperty("userId");
  });
  it("saving the same tmdbId and kind twice returns duplicate with the same id", async () => {
    const { id: userId } = await makeUser(), { id: other } = await makeUser();
    const first = await added(userId);
    expect(await createVaultItem(userId, movie)).toEqual({ status: "duplicate", item: first, restored: false });
    expect((await createVaultItem(userId, { ...movie, kind: "SERIES" })).status).toBe("created");
    expect((await createVaultItem(other, movie)).status).toBe("created");
  });
  it("saving the same urlKey twice returns duplicate, even across kinds", async () => {
    const { id: userId } = await makeUser();
    const input = { kind: "ARTICLE" as const, title: "Article", url: "https://a.com/p", urlKey: "a.com/p" };
    const first = await added(userId, input);
    expect(await createVaultItem(userId, { ...input, kind: "VIDEO", url: "https://a.com/p?utm_source=x" })).toEqual({ status: "duplicate", item: first, restored: false });
  });
  it("manual rows with null tmdbId/urlKey never conflict", async () => {
    const { id: userId } = await makeUser();
    const a = await added(userId, { kind: "MOVIE", title: "Same name" });
    const b = await added(userId, { kind: "MOVIE", title: "Same name" });
    expect(a.id).not.toBe(b.id);
    expect(await listVault(userId)).toHaveLength(2);
  });
  it("a duplicate of a finished item moves it back and reports restored: true, even at the cap", async () => {
    const { id: userId } = await makeUser();
    const first = await added(userId);
    await setVaultDone(userId, first.id, true);
    await fill(userId, 499);
    expect(await createVaultItem(userId, movie)).toEqual({ status: "duplicate", item: first, restored: true });
    expect(await testDb.vaultItem.count({ where: { userId } })).toBe(500);
  });
  it("two simultaneous creates of the same item produce one row for both unique keys", async () => {
    const { id: userId } = await makeUser();
    for (const input of [movie, { kind: "ARTICLE" as const, title: "Link", url: "https://a.com/", urlKey: "a.com" }]) {
      const results = await Promise.all([createVaultItem(userId, input), createVaultItem(userId, input)]);
      expect(results.map((r) => r.status).sort()).toEqual(["created", "duplicate"]);
      const ids = results.map((r) => r.status === "full" ? null : r.item.id);
      expect(ids[0]).toBe(ids[1]);
    }
    expect(await listVault(userId)).toHaveLength(2);
  });
  it("recovers a P2002 race by re-reading and restoring the winner in a new transaction", async () => {
    const { id: userId } = await makeUser();
    const first = await added(userId);
    await setVaultDone(userId, first.id, true);
    const transaction = vi.spyOn(testDb, "$transaction").mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError("Unique constraint failed", { code: "P2002", clientVersion: Prisma.prismaVersion.client }),
    );
    try {
      expect(await createVaultItem(userId, movie)).toEqual({ status: "duplicate", item: first, restored: true });
      expect(transaction).toHaveBeenCalledTimes(2);
    } finally {
      transaction.mockRestore();
    }
    expect(await testDb.vaultItem.count({ where: { userId } })).toBe(1);
  });
  it("at 499 items two simultaneous creates produce exactly one created and one full", async () => {
    const { id: userId } = await makeUser();
    await fill(userId, 499);
    const results = await Promise.all([createVaultItem(userId, movie), createVaultItem(userId, { ...movie, tmdbId: 43 })]);
    expect(results.map((r) => r.status).sort()).toEqual(["created", "full"]);
    expect(await testDb.vaultItem.count({ where: { userId } })).toBe(500);
  });
  it("the 501st returns full, and finished items count", async () => {
    const { id: userId } = await makeUser();
    await fill(userId, 500, true);
    expect(await createVaultItem(userId, movie)).toEqual({ status: "full" });
    expect(await testDb.vaultItem.count({ where: { userId } })).toBe(500);
  });
  it("trims create/update titles and rejects empty, whitespace and over-limit titles", async () => {
    const { id: userId } = await makeUser();
    const first = await added(userId, { ...movie, title: "  Movie  " });
    expect(first.title).toBe("Movie");
    expect((await updateVaultItem(userId, first.id, { title: "  Renamed  " })).title).toBe("Renamed");
    for (const title of ["", "   ", "x".repeat(201)]) {
      await expect(createVaultItem(userId, { ...movie, title })).rejects.toThrow(/Title must be 1 to 200 characters/);
      await expect(updateVaultItem(userId, first.id, { title })).rejects.toThrow(/Title must be 1 to 200 characters/);
    }
    expect((await listVault(userId))[0].title).toBe("Renamed");
  });
  it("rejects a typed title with NUL on create and update", async () => {
    const { id: userId } = await makeUser();
    const first = await added(userId);
    await expect(createVaultItem(userId, { kind: "MOVIE", title: "Du\u0000ne" })).rejects.toBeInstanceOf(z.ZodError);
    await expect(updateVaultItem(userId, first.id, { title: "Du\u0000ne" })).rejects.toBeInstanceOf(z.ZodError);
    expect(await testDb.vaultItem.count({ where: { userId } })).toBe(1);
  });
  it("rejects lengthMins 0, -5, 1441 and fractional values on create and update", async () => {
    const { id: userId } = await makeUser();
    const first = await added(userId);
    for (const lengthMins of [0, -5, 1441, 1.5]) {
      await expect(createVaultItem(userId, { ...movie, lengthMins })).rejects.toThrow(/Length must be a whole number from 1 to 1440/);
      await expect(updateVaultItem(userId, first.id, { lengthMins })).rejects.toThrow(/Length must be a whole number from 1 to 1440/);
    }
    expect((await updateVaultItem(userId, first.id, { lengthMins: 1440 })).lengthMins).toBe(1440);
    expect((await updateVaultItem(userId, first.id, { lengthMins: null })).lengthMins).toBeNull();
  });
  it("rejects null, malformed and mismatched URL keys as validation errors, not crashes", async () => {
    const { id: userId } = await makeUser();
    const invalid = [
      { url: "http://", urlKey: null }, { url: "https://a.com", urlKey: null },
      { url: "http://", urlKey: "a.com" }, { url: "https://a.com", urlKey: "different.com" },
      { urlKey: "a.com" }, { urlKey: "" }, { url: "javascript:alert(1)" },
      { url: `https://a.com/${"x".repeat(2000)}` },
    ];
    for (const extra of invalid) {
      await expect(createVaultItem(userId, { ...movie, ...extra } as unknown as CreateVaultInput)).rejects.toMatchObject({ name: "ZodError", message: expect.stringMatching(/URL|urlKey/) });
    }
    const valid = await added(userId, { kind: "ARTICLE", title: "Link", url: "https://a.com/" });
    expect(valid.url).toBe("https://a.com/");
    expect((await createVaultItem(userId, { kind: "ARTICLE", title: "Again", url: "https://a.com/" })).status).toBe("duplicate");
  });
  it("kind change on an item with tmdbId is refused, allowed without", async () => {
    const { id: userId } = await makeUser();
    const matched = await added(userId);
    await expect(updateVaultItem(userId, matched.id, { kind: "SERIES" })).rejects.toBeInstanceOf(VaultKindLockedError);
    expect((await updateVaultItem(userId, matched.id, { kind: "MOVIE", title: "Renamed" })).title).toBe("Renamed");
    const manual = await added(userId, { kind: "MOVIE", title: "Manual" });
    expect((await updateVaultItem(userId, manual.id, { kind: "VIDEO" })).kind).toBe("VIDEO");
  });
  it("saves a note, a favorite flag and series progress, and keeps them off other kinds", async () => {
    const { id: userId } = await makeUser();
    const show = await added(userId, { kind: "SERIES", title: "A show" });
    expect(show).toMatchObject({ note: null, favorite: false, startedAt: null, season: null, episode: null });
    const started = await updateVaultItem(userId, show.id, { watching: true, season: 2, episode: 4, note: "  from Sam  ", favorite: true });
    expect(started).toMatchObject({ note: "from Sam", favorite: true, season: 2, episode: 4 });
    expect(started.startedAt).not.toBeNull();
    // Starting again keeps the first start time; an empty note clears it.
    const again = await updateVaultItem(userId, show.id, { watching: true, note: "" });
    expect(again.startedAt).toBe(started.startedAt);
    expect(again.note).toBeNull();
    expect((await updateVaultItem(userId, show.id, { watching: false })).startedAt).toBeNull();
    // A movie never holds progress, even if asked.
    const film = await added(userId, { kind: "MOVIE", title: "A film" });
    expect(await updateVaultItem(userId, film.id, { watching: true, season: 1, episode: 1 })).toMatchObject({ startedAt: null, season: null, episode: null });
    // Turning a series into something else drops its progress.
    await updateVaultItem(userId, show.id, { watching: true, season: 3 });
    expect(await updateVaultItem(userId, show.id, { kind: "VIDEO" })).toMatchObject({ startedAt: null, season: null, episode: null });
  });
  it("refuses a note over 300 characters and progress outside 1 to 999", async () => {
    const { id: userId } = await makeUser();
    const show = await added(userId, { kind: "SERIES", title: "A show" });
    await expect(updateVaultItem(userId, show.id, { note: "x".repeat(301) })).rejects.toBeInstanceOf(z.ZodError);
    await expect(updateVaultItem(userId, show.id, { note: "a\u0000b" })).rejects.toBeInstanceOf(z.ZodError);
    for (const season of [0, 1000, 1.5]) await expect(updateVaultItem(userId, show.id, { season })).rejects.toBeInstanceOf(z.ZodError);
  });
  it("setVaultDone true then false sets and clears doneAt, and delete removes only the owned item", async () => {
    const { id: userId } = await makeUser();
    const first = await added(userId), second = await added(userId, { ...movie, tmdbId: 43 });
    const done = await setVaultDone(userId, first.id, true);
    expect(done.doneAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect((await listVault(userId)).find((r) => r.id === first.id)?.doneAt).toBe(done.doneAt);
    expect((await setVaultDone(userId, first.id, false)).doneAt).toBeNull();
    await deleteVaultItem(userId, first.id);
    expect(await listVault(userId)).toEqual([second]);
  });
});

describe("findOrRestoreVaultDuplicate", () => {
  it("returns null when nothing matches and creates nothing", async () => {
    const { id: userId } = await makeUser();
    expect(await findOrRestoreVaultDuplicate(userId, { kind: "MOVIE", tmdbId: 42 })).toBeNull();
    expect(await findOrRestoreVaultDuplicate(userId, { urlKey: "a.com/x" })).toBeNull();
    expect(await testDb.vaultItem.count()).toBe(0);
  });
  it("finds a match by TMDB id or URL key without creating anything", async () => {
    const { id: userId } = await makeUser();
    const film = await added(userId);
    const link = await added(userId, { kind: "ARTICLE", title: "Post", url: "https://a.com/x" });
    expect(await findOrRestoreVaultDuplicate(userId, { kind: "MOVIE", tmdbId: 42 })).toEqual({ status: "duplicate", item: film, restored: false });
    expect(await findOrRestoreVaultDuplicate(userId, { urlKey: "a.com/x" })).toEqual({ status: "duplicate", item: link, restored: false });
    expect(await findOrRestoreVaultDuplicate(userId, { kind: "SERIES", tmdbId: 42 })).toBeNull();
    expect(await testDb.vaultItem.count()).toBe(2);
  });
  it("moves a finished match back and reports restored", async () => {
    const { id: userId } = await makeUser();
    const film = await added(userId);
    await setVaultDone(userId, film.id, true);
    const found = await findOrRestoreVaultDuplicate(userId, { kind: "MOVIE", tmdbId: 42 });
    expect(found).toMatchObject({ status: "duplicate", restored: true, item: { id: film.id, doneAt: null } });
  });
  it("never finds another user's item", async () => {
    const a = await makeUser(), b = await makeUser();
    await added(a.id);
    expect(await findOrRestoreVaultDuplicate(b.id, { kind: "MOVIE", tmdbId: 42 })).toBeNull();
  });
});

describe("vault: watch links", () => {
  const A = { label: null, url: "https://a.com/ep1" };
  const B = { label: "Backup", url: "https://b.com/show" };

  it("creates with links in the same insert and normalizes them", async () => {
    const { id: userId } = await makeUser();
    const result = await createVaultItem(userId, { kind: "SERIES", title: "Show", tmdbId: 7, watchLinks: [{ url: "https://A.com/ep1" } as never, { label: " Backup ", url: "https://b.com/show" }] });
    expect(result).toMatchObject({ status: "created", item: { watchLinks: [A, B] } });
    expect((await listVault(userId))[0].watchLinks).toEqual([A, B]);
  });
  it("a new item has no links, and a duplicate never overwrites the links already there", async () => {
    const { id: userId } = await makeUser();
    const first = await createVaultItem(userId, { kind: "MOVIE", title: "Film", tmdbId: 9 });
    expect(first).toMatchObject({ item: { watchLinks: [] } });
    await updateVaultItem(userId, (first as { item: { id: string } }).item.id, { watchLinks: [A] });
    const again = await createVaultItem(userId, { kind: "MOVIE", title: "Film", tmdbId: 9, watchLinks: [B] });
    expect(again).toMatchObject({ status: "duplicate", item: { watchLinks: [A] } });
  });
  it("refuses bad links on create and update", async () => {
    const { id: userId } = await makeUser();
    const made = await createVaultItem(userId, { kind: "VIDEO", title: "Clip" });
    const id = (made as { item: { id: string } }).item.id;
    const bad = [[{ label: null, url: "javascript:alert(1)" }], [{ label: "x".repeat(41), url: "https://a.com" }], [A, A],
      Array.from({ length: 6 }, (_, i) => ({ label: null, url: `https://a.com/${i}` }))];
    for (const watchLinks of bad) {
      await expect(createVaultItem(userId, { kind: "VIDEO", title: "Other", watchLinks })).rejects.toBeInstanceOf(z.ZodError);
      await expect(updateVaultItem(userId, id, { watchLinks })).rejects.toBeInstanceOf(z.ZodError);
    }
    expect((await listVault(userId)).find((i) => i.id === id)?.watchLinks).toEqual([]);
  });
  it("an update without watchLinks keeps them, an empty list clears them, a list replaces them", async () => {
    const { id: userId } = await makeUser();
    const made = await createVaultItem(userId, { kind: "VIDEO", title: "Clip", watchLinks: [A, B] });
    const id = (made as { item: { id: string } }).item.id;
    expect((await updateVaultItem(userId, id, { title: "Renamed" })).watchLinks).toEqual([A, B]);
    expect((await updateVaultItem(userId, id, { watchLinks: [B] })).watchLinks).toEqual([B]);
    expect((await updateVaultItem(userId, id, { watchLinks: [] })).watchLinks).toEqual([]);
  });
  it("a stored value that is not valid reads as no links instead of breaking the list", async () => {
    const { id: userId } = await makeUser();
    const good = await createVaultItem(userId, { kind: "VIDEO", title: "Good", watchLinks: [A] });
    const broken = await testDb.vaultItem.create({ data: { userId, kind: "VIDEO", title: "Broken", watchLinks: [{ url: "javascript:1" }, 5] as Prisma.InputJsonValue } });
    const items = await listVault(userId);
    expect(items.find((i) => i.id === broken.id)?.watchLinks).toEqual([]);
    expect(items.find((i) => i.id === (good as { item: { id: string } }).item.id)?.watchLinks).toEqual([A]);
  });
  it("setDefaultWatchLink sets, replaces, promotes and clears", async () => {
    const { id: userId } = await makeUser();
    const made = await createVaultItem(userId, { kind: "SERIES", title: "Show", watchLinks: [] });
    const id = (made as { item: { id: string } }).item.id;
    expect((await setDefaultWatchLink(userId, id, "https://a.com/ep1")).watchLinks).toEqual([A]);
    expect((await setDefaultWatchLink(userId, id, "https://a.com/ep2")).watchLinks).toEqual([{ label: null, url: "https://a.com/ep2" }]);
    await updateVaultItem(userId, id, { watchLinks: [{ label: "Main", url: "https://a.com/ep2" }, B] });
    expect((await setDefaultWatchLink(userId, id, "https://a.com/ep3")).watchLinks).toEqual([{ label: "Main", url: "https://a.com/ep3" }, B]);
    expect((await setDefaultWatchLink(userId, id, "https://B.com/show")).watchLinks).toEqual([B]);
    expect((await setDefaultWatchLink(userId, id, null)).watchLinks).toEqual([]);
    expect((await setDefaultWatchLink(userId, id, null)).watchLinks).toEqual([]);
  });
  it("setDefaultWatchLink refuses a bad address, a missing id and another user's item, and changes nothing", async () => {
    const { id: userId } = await makeUser();
    const other = await makeUser();
    const made = await createVaultItem(userId, { kind: "SERIES", title: "Show", watchLinks: [A] });
    const id = (made as { item: { id: string } }).item.id;
    await expect(setDefaultWatchLink(userId, id, "not a url")).rejects.toBeInstanceOf(z.ZodError);
    await expect(setDefaultWatchLink(userId, "missing", "https://a.com/")).rejects.toBeInstanceOf(VaultNotFoundError);
    await expect(setDefaultWatchLink(other.id, id, "https://evil.com/")).rejects.toBeInstanceOf(VaultNotFoundError);
    expect((await listVault(userId))[0].watchLinks).toEqual([A]);
  });
  it("two simultaneous clears each remove one link, so none is lost", async () => {
    const { id: userId } = await makeUser();
    const links = ["https://a.com/1", "https://a.com/2", "https://a.com/3"].map((url) => ({ label: null, url }));
    const made = await createVaultItem(userId, { kind: "SERIES", title: "Show", watchLinks: links });
    const id = (made as { item: { id: string } }).item.id;
    await Promise.all([setDefaultWatchLink(userId, id, null), setDefaultWatchLink(userId, id, null)]);
    expect((await listVault(userId))[0].watchLinks).toEqual([links[2]]);
  });
  it("two simultaneous default changes both apply in turn and leave a valid list", async () => {
    const { id: userId } = await makeUser();
    const made = await createVaultItem(userId, { kind: "SERIES", title: "Show", watchLinks: [A, B] });
    const id = (made as { item: { id: string } }).item.id;
    await Promise.all([setDefaultWatchLink(userId, id, "https://a.com/ep2"), setDefaultWatchLink(userId, id, "https://a.com/ep3")]);
    const links = (await listVault(userId))[0].watchLinks;
    expect(links).toHaveLength(2);
    expect(links[1]).toEqual(B);
    expect(["https://a.com/ep2", "https://a.com/ep3"]).toContain(links[0].url);
  });
});
