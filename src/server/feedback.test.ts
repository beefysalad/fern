import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeUser, resetDb, testDb } from "@/test/db";
vi.mock("@/lib/db", async () => ({ db: (await import("@/test/db")).testDb }));
import { getMyFeedback, getReviewSummary, listPublicComments, submitFeedback } from "./feedback";

const visitor = { userId: null, ipHash: "ip1" };
beforeEach(resetDb);

describe("feedback", () => {
  it("replaces a signed-in person's earlier rating instead of adding another", async () => {
    const u = await makeUser();
    await submitFeedback({ rating: 3 }, { userId: u.id, ipHash: null });
    await submitFeedback({ rating: 5, message: "Great", showPublic: true }, { userId: u.id, accountName: "Maya Santos", ipHash: null });
    expect(await testDb.feedback.count()).toBe(1);
    expect(await getMyFeedback(u.id)).toEqual({ rating: 5, message: "Great", showPublic: true });
    expect((await testDb.feedback.findFirstOrThrow()).name).toBe("Maya");
  });
  it("summarises ratings and rounds the average to one decimal", async () => {
    for (const rating of [5, 5, 4]) await submitFeedback({ rating }, { userId: null, ipHash: null });
    expect(await getReviewSummary()).toEqual({ count: 3, average: 4.7, stars: [0, 0, 0, 1, 2], comments: 0 });
    await resetDb();
    expect(await getReviewSummary()).toEqual({ count: 0, average: null, stars: [0, 0, 0, 0, 0], comments: 0 });
  });
  it("only shows comments the author allowed, that are not hidden, without email", async () => {
    await submitFeedback({ rating: 5, message: "Public one", name: "Jon Doe", email: "jon@example.com", showPublic: true }, visitor);
    await submitFeedback({ rating: 4, message: "Private one" }, visitor);
    await submitFeedback({ rating: 1, message: "Hidden one", showPublic: true }, visitor);
    await testDb.feedback.updateMany({ where: { message: "Hidden one" }, data: { hidden: true } });
    const { items } = await listPublicComments();
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ name: "Jon", message: "Public one", rating: 5 });
    expect(JSON.stringify(items)).not.toContain("example.com");
    expect((await getReviewSummary()).comments).toBe(1);
  });
  it("cannot make an empty note public", async () => {
    await submitFeedback({ rating: 5, showPublic: true }, visitor);
    expect((await testDb.feedback.findFirstOrThrow()).showPublic).toBe(false);
  });
  it("drops bot submissions and rate limits one address", async () => {
    await submitFeedback({ rating: 5, website: "http://spam" }, visitor);
    expect(await testDb.feedback.count()).toBe(0);
    for (let i = 0; i < 5; i++) await submitFeedback({ rating: 4 }, visitor);
    await expect(submitFeedback({ rating: 4 }, visitor)).rejects.toThrow(/Too many/);
    await submitFeedback({ rating: 4 }, { userId: null, ipHash: "ip2" });
  });
  it("holds the limit against a burst of simultaneous submissions", async () => {
    const results = await Promise.allSettled(Array.from({ length: 12 }, () => submitFeedback({ rating: 1 }, visitor)));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(5);
    expect(await testDb.feedback.count()).toBe(5);
  });
  it("still limits visitors whose address is unknown, as one group", async () => {
    for (let i = 0; i < 5; i++) await submitFeedback({ rating: 4 }, { userId: null, ipHash: null });
    await expect(submitFeedback({ rating: 4 }, { userId: null, ipHash: null })).rejects.toThrow(/Too many/);
  });
  it("rejects bad input", async () => {
    await expect(submitFeedback({ rating: 6 }, visitor)).rejects.toThrow();
    await expect(submitFeedback({ rating: 4, email: "nope" }, visitor)).rejects.toThrow();
  });
  it("filters public comments by rating", async () => {
    for (const rating of [5, 4, 3, 1]) await submitFeedback({ rating, message: `r${rating}`, showPublic: true }, { userId: null, ipHash: `ip-${rating}` });
    expect((await listPublicComments(0, "5")).items.map((c) => c.rating)).toEqual([5]);
    expect((await listPublicComments(0, "4")).items.map((c) => c.rating)).toEqual([4]);
    expect((await listPublicComments(0, "low")).items.map((c) => c.rating).sort()).toEqual([1, 3]);
    expect((await listPublicComments(0, "all")).items).toHaveLength(4);
  });
  it("pages comments", async () => {
    for (let i = 0; i < 22; i++) await submitFeedback({ rating: 5, message: `m${i}`, showPublic: true }, { userId: null, ipHash: `ip-${i}` });
    const first = await listPublicComments();
    expect(first.items).toHaveLength(20);
    expect(first.more).toBe(true);
    expect((await listPublicComments(20)).items).toHaveLength(2);
  });
});
