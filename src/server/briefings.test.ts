import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeUser, resetDb, testDb } from "@/test/db";
import { obtainOAuthGrant, seedMcpResource } from "@/test/oauth";
import { todayIn } from "@/lib/fern/dates";
import type { BriefingInput } from "@/lib/fern/briefing";

// Keys a local .env may carry must not switch on Turnstile or email for the sign-up in the OAuth fixture.
vi.hoisted(() => {
  process.env.TURNSTILE_SECRET_KEY = "";
  process.env.RESEND_API_KEY = "";
});
vi.mock("@/lib/db", async () => ({ db: (await import("@/test/db")).testDb }));
import {
  BriefingNotFoundError, dismissBriefing, deleteBriefing, getBriefing, hasAssistantConnected, listBriefings,
  claimItem, releaseItem, saveBriefing, setItemHandled,
} from "./briefings";

const TODAY = "2026-12-09";
// Reads drop briefings past 30 days by the real clock, so the clock is pinned (Date only; timers stay real for the database).
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-12-09T04:00:00Z")); });
afterEach(() => { vi.useRealTimers(); });
const input = (over: Partial<BriefingInput> = {}): BriefingInput => ({
  kind: "DAILY", title: "Wednesday", summary: "Quiet.", sources: ["Slack"],
  sections: [{ heading: "Needs you", group: "needs", items: [{ text: "Reply to Sam" }, { text: "Review PR", url: "https://example.com/pr" }] }],
  ...over,
});

beforeEach(resetDb);

describe("saveBriefing", () => {
  it("creates a briefing with server-assigned ids and defaults forDate to today", async () => {
    const { id: userId } = await makeUser();
    const saved = await saveBriefing(userId, input(), TODAY);
    expect(saved.replaced).toBe(false);
    const view = (await getBriefing(userId, {}))!;
    expect(view).toMatchObject({ id: saved.id, kind: "DAILY", forDate: TODAY, dismissed: false, taskedItems: [] });
    const ids = view.sections.flatMap((s) => [s.id, ...s.items.map((i) => i.id)]);
    expect(ids).toHaveLength(3);
    expect(new Set(ids).size).toBe(3);
  });

  it("does not accept ids from the caller", async () => {
    const { id: userId } = await makeUser();
    const bad = input({ sections: [{ heading: "h", group: "needs", items: [{ text: "a", id: "mine" } as never] }] });
    await expect(saveBriefing(userId, bad, TODAY)).rejects.toThrow();
    expect(await testDb.briefing.count()).toBe(0);
  });

  it("replaces the same daily slot, resets dismissal and task marks, and keeps one row", async () => {
    const { id: userId } = await makeUser();
    const first = await saveBriefing(userId, input(), TODAY);
    const view = (await getBriefing(userId, {}))!;
    await dismissBriefing(userId, first.id);
    await claimItem(userId, first.id, view.sections[0].items[0].id);
    const second = await saveBriefing(userId, input({ title: "Rewritten" }), TODAY);
    expect(second).toEqual({ id: first.id, replaced: true });
    const rows = await testDb.briefing.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ title: "Rewritten", dismissedAt: null, taskedItems: [] });
  });

  it("always creates a new row for CUSTOM", async () => {
    const { id: userId } = await makeUser();
    const a = await saveBriefing(userId, input({ kind: "CUSTOM" }), TODAY);
    const b = await saveBriefing(userId, input({ kind: "CUSTOM" }), TODAY);
    expect(a.replaced).toBe(false);
    expect(b.replaced).toBe(false);
    expect(await testDb.briefing.count()).toBe(2);
  });

  it("refuses a future date and one older than 30 days, and allows exactly 30", async () => {
    const { id: userId } = await makeUser();
    await expect(saveBriefing(userId, input({ forDate: "2026-12-10" }), TODAY)).rejects.toThrow(/future/);
    await expect(saveBriefing(userId, input({ forDate: "2026-11-08" }), TODAY)).rejects.toThrow(/older than 30 days/);
    await expect(saveBriefing(userId, input({ forDate: "2026-11-09" }), TODAY)).resolves.toMatchObject({ replaced: false });
  });

  it("caps at 50 briefings: replacing is fine, a 51st new slot is refused", async () => {
    const { id: userId } = await makeUser();
    for (let i = 0; i < 50; i++) await saveBriefing(userId, input({ kind: "CUSTOM", title: `b${i}` }), TODAY);
    await expect(saveBriefing(userId, input({ kind: "CUSTOM" }), TODAY)).rejects.toThrow("You have reached the briefing limit");
    expect(await testDb.briefing.count({ where: { userId } })).toBe(50);
  });

  it("still replaces an existing slot when the user is at 50", async () => {
    const { id: userId } = await makeUser();
    await saveBriefing(userId, input(), TODAY);
    for (let i = 0; i < 49; i++) await saveBriefing(userId, input({ kind: "CUSTOM" }), TODAY);
    await expect(saveBriefing(userId, input({ title: "Replaced" }), TODAY)).resolves.toMatchObject({ replaced: true });
    expect(await testDb.briefing.count({ where: { userId } })).toBe(50);
  });

  it("keeps one row when two saves for a slot run at once, and exactly one replaces", async () => {
    const { id: userId } = await makeUser();
    const results = await Promise.all([saveBriefing(userId, input({ title: "A" }), TODAY), saveBriefing(userId, input({ title: "B" }), TODAY)]);
    expect(results.filter((r) => r.replaced)).toHaveLength(1);
    expect(await testDb.briefing.count({ where: { userId } })).toBe(1);
  });

  it("prunes briefings older than 30 days on a save", async () => {
    const { id: userId } = await makeUser();
    const old = await testDb.briefing.create({ data: { userId, kind: "DAILY", slot: "daily:2026-11-01", forDate: new Date("2026-11-01"), title: "Old", summary: "s", sections: [] } });
    const edge = await testDb.briefing.create({ data: { userId, kind: "DAILY", slot: "daily:2026-11-09", forDate: new Date("2026-11-09"), title: "Edge", summary: "s", sections: [] } });
    await listBriefings(userId);
    await getBriefing(userId, {});
    expect(await testDb.briefing.count()).toBe(2);
    await saveBriefing(userId, input(), TODAY);
    const ids = (await testDb.briefing.findMany()).map((r) => r.id);
    expect(ids).not.toContain(old.id);
    expect(ids).toContain(edge.id);
  });

  it("uses the user's zone: a Sunday night UTC is already Monday in Manila", async () => {
    const { id: userId } = await makeUser();
    const today = todayIn("Asia/Manila", new Date("2026-12-13T23:30:00Z"));
    expect(today).toBe("2026-12-14");
    await saveBriefing(userId, input({ kind: "WEEKLY" }), today);
    const row = await testDb.briefing.findFirstOrThrow();
    expect(row.slot).toBe("weekly:2026-12-14");
    expect(row.forDate.toISOString().slice(0, 10)).toBe("2026-12-14");
  });
});

describe("reading and changing briefings", () => {
  it("lists only the caller's briefings, newest forDate first", async () => {
    const { id: userId } = await makeUser(), { id: other } = await makeUser();
    await saveBriefing(userId, input({ forDate: "2026-12-07" }), TODAY);
    await saveBriefing(userId, input(), TODAY);
    await saveBriefing(other, input({ title: "Not yours" }), TODAY);
    const list = await listBriefings(userId);
    expect(list.map((b) => b.forDate)).toEqual(["2026-12-09", "2026-12-07"]);
    expect(await getBriefing(userId, { kind: "WEEKLY" })).toBeNull();
    expect((await getBriefing(userId, { forDate: "2026-12-07" }))?.forDate).toBe("2026-12-07");
  });

  it("dismisses, and claims an item only once, ignoring unknown item ids", async () => {
    const { id: userId } = await makeUser();
    const { id } = await saveBriefing(userId, input(), TODAY);
    const itemId = (await getBriefing(userId, {}))!.sections[0].items[0].id;
    expect((await dismissBriefing(userId, id)).dismissed).toBe(true);
    expect(await claimItem(userId, id, itemId)).toMatchObject({ claimed: true, briefing: { taskedItems: [itemId] } });
    expect(await claimItem(userId, id, itemId)).toMatchObject({ claimed: false, briefing: { taskedItems: [itemId] } });
    expect(await claimItem(userId, id, "nope")).toMatchObject({ claimed: false, briefing: { taskedItems: [itemId] } });
  });

  it("hands an item to only one of two simultaneous claims, and a release frees it", async () => {
    const { id: userId } = await makeUser();
    const { id } = await saveBriefing(userId, input(), TODAY);
    const itemId = (await getBriefing(userId, {}))!.sections[0].items[0].id;
    const results = await Promise.all([claimItem(userId, id, itemId), claimItem(userId, id, itemId)]);
    expect(results.filter((r) => r.claimed)).toHaveLength(1);
    expect((await releaseItem(userId, id, itemId)).taskedItems).toEqual([]);
    expect((await claimItem(userId, id, itemId)).claimed).toBe(true);
  });

  it("marks an item handled and unhandled, ignores unknown ids, and a re-save clears the marks", async () => {
    const { id: userId } = await makeUser();
    const { id } = await saveBriefing(userId, input(), TODAY);
    const itemId = (await getBriefing(userId, {}))!.sections[0].items[0].id;
    expect((await setItemHandled(userId, id, itemId, true)).handledItems).toEqual([itemId]);
    expect((await setItemHandled(userId, id, itemId, true)).handledItems).toEqual([itemId]);
    expect((await setItemHandled(userId, id, "nope", true)).handledItems).toEqual([itemId]);
    expect((await setItemHandled(userId, id, itemId, false)).handledItems).toEqual([]);
    await setItemHandled(userId, id, itemId, true);
    await saveBriefing(userId, input({ title: "Rewritten" }), TODAY);
    expect((await getBriefing(userId, {}))!.handledItems).toEqual([]);
  });

  it("refuses to mark another user's item handled", async () => {
    const { id: userId } = await makeUser(), { id: other } = await makeUser();
    const { id } = await saveBriefing(userId, input(), TODAY);
    const itemId = (await getBriefing(userId, {}))!.sections[0].items[0].id;
    await expect(setItemHandled(other, id, itemId, true)).rejects.toBeInstanceOf(BriefingNotFoundError);
  });

  it("keeps the time Claude wrote the briefing when it is hidden or an item is claimed", async () => {
    const { id: userId } = await makeUser();
    const { id } = await saveBriefing(userId, input(), TODAY);
    const itemId = (await getBriefing(userId, {}))!.sections[0].items[0].id;
    const written = (await getBriefing(userId, {}))!.updatedAt;
    vi.setSystemTime(new Date("2026-12-09T09:00:00Z"));
    await dismissBriefing(userId, id);
    await claimItem(userId, id, itemId);
    await setItemHandled(userId, id, itemId, true);
    expect((await getBriefing(userId, {}))!.updatedAt).toBe(written);
  });

  it("records when it was hidden, and hiding again on a later day moves that day", async () => {
    const { id: userId } = await makeUser();
    const { id } = await saveBriefing(userId, input(), TODAY);
    const first = (await dismissBriefing(userId, id)).dismissedAt;
    vi.setSystemTime(new Date("2026-12-10T04:00:00Z"));
    const second = (await dismissBriefing(userId, id)).dismissedAt;
    expect(first).toBe("2026-12-09T04:00:00.000Z");
    expect(second).toBe("2026-12-10T04:00:00.000Z");
  });

  it("does not return a briefing past its 30 days, even if no save has removed it", async () => {
    const { id: userId } = await makeUser();
    await saveBriefing(userId, input({ forDate: "2026-11-10" }), "2026-11-10");
    await saveBriefing(userId, input({ forDate: "2026-12-05" }), "2026-12-05");
    vi.setSystemTime(new Date("2026-12-20T04:00:00Z")); // Nov 10 is now 40 days old, Dec 5 is 15
    expect((await listBriefings(userId)).map((b) => b.forDate)).toEqual(["2026-12-05"]);
    expect(await getBriefing(userId, { forDate: "2026-11-10" })).toBeNull();
    expect(await getBriefing(userId, {})).toMatchObject({ forDate: "2026-12-05" });
  });

  it("refuses another user's briefing and changes nothing", async () => {
    const { id: userId } = await makeUser(), { id: other } = await makeUser();
    const { id } = await saveBriefing(userId, input(), TODAY);
    const itemId = (await getBriefing(userId, {}))!.sections[0].items[0].id;
    await expect(dismissBriefing(other, id)).rejects.toBeInstanceOf(BriefingNotFoundError);
    await expect(claimItem(other, id, itemId)).rejects.toBeInstanceOf(BriefingNotFoundError);
    await expect(deleteBriefing(other, id)).rejects.toBeInstanceOf(BriefingNotFoundError);
    expect(await testDb.briefing.findUniqueOrThrow({ where: { id } })).toMatchObject({ dismissedAt: null, taskedItems: [] });
  });

  it("deletes the caller's briefing", async () => {
    const { id: userId } = await makeUser();
    const { id } = await saveBriefing(userId, input(), TODAY);
    await deleteBriefing(userId, id);
    expect(await testDb.briefing.count()).toBe(0);
  });
});

describe("hasAssistantConnected", () => {
  const token = (userId: string, over: Record<string, unknown> = {}) => testDb.apiToken.create({
    data: { userId, name: "t", tokenHash: crypto.randomUUID(), prefix: "fern_", canWrite: false, areas: [], ...over },
  });
  it("is true for a live token and false for none, revoked or expired ones", async () => {
    const { id: userId } = await makeUser();
    expect(await hasAssistantConnected(userId)).toBe(false);
    await token(userId, { revokedAt: new Date() });
    await token(userId, { expiresAt: new Date(Date.now() - 1000) });
    expect(await hasAssistantConnected(userId)).toBe(false);
    await token(userId, { expiresAt: new Date(Date.now() + 86_400_000) });
    expect(await hasAssistantConnected(userId)).toBe(true);
  });
  it("is true for a user with an OAuth grant and no token, false for a user with neither", async () => {
    await seedMcpResource();
    const granted = await obtainOAuthGrant({ scope: "mcp:read offline_access" });
    expect(await testDb.apiToken.count({ where: { userId: granted.userId } })).toBe(0);
    expect(await hasAssistantConnected(granted.userId)).toBe(true);
    const { id: other } = await makeUser();
    expect(await hasAssistantConnected(other)).toBe(false);
  });
});
