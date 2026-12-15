import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeUser, resetDb, testDb } from "@/test/db";

vi.mock("@/lib/db", async () => ({ db: (await import("@/test/db")).testDb }));
import { takeQuota, withPreviewSlot } from "./vault-quota";

beforeEach(resetDb);
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe("takeQuota", () => {
  it("limits password reset attempts to five per 15-minute window per account", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-14T10:00:10Z") });
    const a = await makeUser(), b = await makeUser();
    for (let i = 0; i < 5; i++) expect(await takeQuota(a.id, "pwreset")).toBe(true);
    expect(await takeQuota(a.id, "pwreset")).toBe(false);
    expect(await takeQuota(b.id, "pwreset")).toBe(true);
    vi.setSystemTime(new Date("2026-12-14T10:14:59Z"));
    expect(await takeQuota(a.id, "pwreset")).toBe(false);
    vi.setSystemTime(new Date("2026-12-14T10:15:00Z"));
    expect(await takeQuota(a.id, "pwreset")).toBe(true);
  });

  it("refuses the 31st tmdb call in a minute and leaves another user unaffected", async () => {
    const a = await makeUser();
    const b = await makeUser();
    for (let i = 0; i < 30; i++) expect(await takeQuota(a.id, "tmdb", 30, 60)).toBe(true);
    expect(await takeQuota(a.id, "tmdb", 30, 60)).toBe(false);
    expect(await takeQuota(b.id, "tmdb", 30, 60)).toBe(true);
  });

  it("buckets are independent", async () => {
    const a = await makeUser();
    expect(await takeQuota(a.id, "tmdb", 1, 60)).toBe(true);
    expect(await takeQuota(a.id, "tmdb", 1, 60)).toBe(false);
    expect(await takeQuota(a.id, "preview", 1, 60)).toBe(true);
  });

  it("is atomic under concurrency: exactly limit calls succeed", async () => {
    const a = await makeUser();
    const results = await Promise.all(Array.from({ length: 15 }, () => takeQuota(a.id, "preview", 10, 60)));
    expect(results.filter(Boolean)).toHaveLength(10);
    expect((await testDb.vaultUsage.findFirstOrThrow({ where: { userId: a.id } })).count).toBe(15);
  });

  it("a new window resets the count", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-08T10:00:10Z") });
    const a = await makeUser();
    expect(await takeQuota(a.id, "tmdb", 1, 60)).toBe(true);
    expect(await takeQuota(a.id, "tmdb", 1, 60)).toBe(false);
    vi.setSystemTime(new Date("2026-12-08T10:01:05Z"));
    expect(await takeQuota(a.id, "tmdb", 1, 60)).toBe(true);
  });
});

describe("takeQuota pruning", () => {
  const seed = async (userId: string) => {
    const now = Date.now();
    await testDb.vaultUsage.createMany({ data: [
      { userId, bucket: "tmdb", windowStart: new Date(now - 2 * 3_600_000), count: 5 },
      { userId, bucket: "preview", windowStart: new Date(now - 90 * 60_000), count: 5 },
      { userId, bucket: "preview", windowStart: new Date(now - 10 * 60_000), count: 5 },
    ] });
  };
  it("now and then deletes usage rows older than an hour, for every user, and keeps recent ones", async () => {
    const a = await makeUser(), b = await makeUser();
    await seed(a.id); await seed(b.id);
    vi.spyOn(Math, "random").mockReturnValue(0);
    expect(await takeQuota(a.id, "tmdb")).toBe(true);
    const left = await testDb.vaultUsage.findMany({ select: { userId: true, windowStart: true } });
    expect(left.every((row) => row.windowStart.getTime() > Date.now() - 3_600_000)).toBe(true);
    expect(left.filter((row) => row.userId === b.id)).toHaveLength(1);
    expect(left.filter((row) => row.userId === a.id)).toHaveLength(2);
  });
  it("usually leaves old rows alone", async () => {
    const a = await makeUser();
    await seed(a.id);
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    await takeQuota(a.id, "tmdb");
    expect(await testDb.vaultUsage.count()).toBe(4);
  });
});

describe("withPreviewSlot", () => {
  it("three simultaneous previews: the third gets null, and the slot frees afterwards", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const fn = async () => { await gate; return "ok"; };
    const p1 = withPreviewSlot("u1", fn);
    const p2 = withPreviewSlot("u1", fn);
    expect(await withPreviewSlot("u1", fn)).toBeNull();
    expect(await withPreviewSlot("u2", async () => "other")).toBe("other");
    release();
    expect(await p1).toBe("ok");
    expect(await p2).toBe("ok");
    expect(await withPreviewSlot("u1", async () => "again")).toBe("again");
  });

  it("frees the slot when fn throws", async () => {
    for (let i = 0; i < 3; i++) await expect(withPreviewSlot("u3", async () => { throw new Error("x"); })).rejects.toThrow("x");
    expect(await withPreviewSlot("u3", async () => "fine")).toBe("fine");
  });
});
