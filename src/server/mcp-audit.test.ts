import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { makeUser, resetDb, testDb } from "@/test/db";
vi.mock("@/lib/db", async () => ({ db: (await import("@/test/db")).testDb }));
import { createApiToken } from "./api-tokens";
import { claimCall, finishCall, pruneCalls, RATE_PER_MINUTE, recentCalls } from "./mcp-audit";

const NOW = new Date("2026-12-09T12:00:00.000Z");
const DAY = 86_400_000;
beforeEach(resetDb);
afterAll(() => testDb.$disconnect());

async function make() {
  const user = await makeUser();
  const { id } = await createApiToken(user.id, { name: "Claude", canWrite: false, areas: ["sleep"], expiresInDays: null }, NOW);
  return { userId: user.id, tokenId: id };
}

describe("mcp audit", () => {
  it("allows 120 calls a minute, then refuses without inserting", async () => {
    const { tokenId } = await make();
    for (let i = 0; i < RATE_PER_MINUTE; i++) expect(await claimCall(tokenId, "get_sleep", NOW)).not.toBeNull();
    expect(await claimCall(tokenId, "get_sleep", NOW)).toBeNull();
    expect(await testDb.mcpCall.count({ where: { tokenId } })).toBe(RATE_PER_MINUTE);
  });

  it("allows calls again a minute later", async () => {
    const { tokenId } = await make();
    for (let i = 0; i < RATE_PER_MINUTE; i++) await claimCall(tokenId, "t", NOW);
    expect(await claimCall(tokenId, "t", new Date(NOW.getTime() + 60_001))).not.toBeNull();
  });

  it("never exceeds the limit under concurrency", async () => {
    const { tokenId } = await make();
    const results = await Promise.all(Array.from({ length: 130 }, () => claimCall(tokenId, "t", NOW)));
    expect(results.filter(Boolean)).toHaveLength(120);
    expect(await testDb.mcpCall.count({ where: { tokenId } })).toBe(120);
  });

  it("keeps limits separate per token", async () => {
    const a = await make();
    const b = await make();
    for (let i = 0; i < RATE_PER_MINUTE; i++) await claimCall(a.tokenId, "t", NOW);
    expect(await claimCall(b.tokenId, "t", NOW)).not.toBeNull();
  });

  it("starts rows as not ok and finishCall sets ok", async () => {
    const { tokenId } = await make();
    const claim = await claimCall(tokenId, "t", NOW);
    expect((await testDb.mcpCall.findUniqueOrThrow({ where: { id: claim!.callId } })).ok).toBe(false);
    await finishCall(claim!.callId, true);
    expect((await testDb.mcpCall.findUniqueOrThrow({ where: { id: claim!.callId } })).ok).toBe(true);
  });

  it("lists recent calls newest first, only for the token's owner", async () => {
    const { userId, tokenId } = await make();
    const first = await claimCall(tokenId, "first", NOW);
    await claimCall(tokenId, "second", new Date(NOW.getTime() + 1000));
    await finishCall(first!.callId, true);
    const list = await recentCalls(userId, tokenId);
    expect(list.map((c) => c.tool)).toEqual(["second", "first"]);
    expect(list[1]).toEqual({ tool: "first", ok: true, at: NOW });
    expect(await recentCalls(userId, tokenId, 1)).toHaveLength(1);
    const other = await makeUser();
    expect(await recentCalls(other.id, tokenId)).toEqual([]);
  });

  it("prunes rows older than 30 days and keeps newer ones", async () => {
    const { tokenId } = await make();
    await testDb.mcpCall.create({ data: { tokenId, tool: "old", at: new Date(NOW.getTime() - 31 * DAY) } });
    await testDb.mcpCall.create({ data: { tokenId, tool: "recent", at: new Date(NOW.getTime() - 29 * DAY) } });
    await pruneCalls(NOW);
    expect((await testDb.mcpCall.findMany({ where: { tokenId } })).map((c) => c.tool)).toEqual(["recent"]);
  });

  it("prunes old rows of the token when a call is claimed", async () => {
    const { tokenId } = await make();
    await testDb.mcpCall.create({ data: { tokenId, tool: "old", at: new Date(NOW.getTime() - 31 * DAY) } });
    await claimCall(tokenId, "new", NOW);
    expect((await testDb.mcpCall.findMany({ where: { tokenId } })).map((c) => c.tool)).toEqual(["new"]);
  });

  it("sweeps every token's old rows on a claim, including a revoked token's", async () => {
    const a = await make(), b = await make();
    await testDb.apiToken.update({ where: { id: b.tokenId }, data: { revokedAt: NOW } });
    await testDb.mcpCall.create({ data: { tokenId: b.tokenId, tool: "old", at: new Date(NOW.getTime() - 31 * DAY) } });
    await testDb.mcpCall.create({ data: { tokenId: b.tokenId, tool: "recent", at: new Date(NOW.getTime() - 29 * DAY) } });
    await claimCall(a.tokenId, "new", NOW);
    expect((await testDb.mcpCall.findMany({ where: { tokenId: b.tokenId } })).map((c) => c.tool)).toEqual(["recent"]);
  });

  it("stores no arguments or results", () => {
    expect(Object.keys(testDb.mcpCall.fields).sort()).toEqual(["at", "id", "ok", "tokenId", "tool"]);
  });

  it("still returns the claim when the sweep fails, and retries the sweep on a later call", async () => {
    const { tokenId } = await make();
    await testDb.mcpCall.create({ data: { tokenId, tool: "old", at: new Date(NOW.getTime() - 31 * DAY) } });
    const spy = vi.spyOn(testDb.mcpCall, "deleteMany").mockRejectedValueOnce(new Error("blip"));
    const claim = await claimCall(tokenId, "new", NOW);
    expect(claim).not.toBeNull();
    expect(await testDb.mcpCall.count({ where: { tokenId, tool: "old" } })).toBe(1);
    await claimCall(tokenId, "again", new Date(NOW.getTime() + 1000));
    expect(await testDb.mcpCall.count({ where: { tokenId, tool: "old" } })).toBe(0);
    spy.mockRestore();
  });

  it("does not count a call made exactly 60 seconds ago", async () => {
    const { tokenId } = await make();
    await testDb.mcpCall.createMany({ data: Array.from({ length: RATE_PER_MINUTE }, () => ({ tokenId, tool: "t", at: NOW })) });
    expect(await claimCall(tokenId, "t", new Date(NOW.getTime() + 60_000))).not.toBeNull();
  });

  it("clamps the recentCalls limit to 1..100", async () => {
    const { userId, tokenId } = await make();
    await testDb.mcpCall.createMany({ data: Array.from({ length: 105 }, (_, i) => ({ tokenId, tool: "t", at: new Date(NOW.getTime() + i) })) });
    expect(await recentCalls(userId, tokenId, 500)).toHaveLength(100);
    expect(await recentCalls(userId, tokenId, 0)).toHaveLength(1);
    expect(await recentCalls(userId, tokenId, -5)).toHaveLength(1);
  });
});
