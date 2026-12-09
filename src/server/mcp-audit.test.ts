import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
vi.hoisted(() => {
  process.env.TURNSTILE_SECRET_KEY = "";
  process.env.RESEND_API_KEY = "";
});
import { makeUser, resetDb, testDb } from "@/test/db";
vi.mock("@/lib/db", async () => ({ db: (await import("@/test/db")).testDb }));
import { obtainOAuthGrant, seedMcpResource } from "@/test/oauth";
import { createApiToken } from "./api-tokens";
import { resolveOAuthAccess } from "./oauth-grants";
import { callLockKey, claimCall, finishCall, pruneCalls, RATE_PER_MINUTE, recentCalls } from "./mcp-audit";

const NOW = new Date("2026-12-09T12:00:00.000Z");
const DAY = 86_400_000;
beforeEach(resetDb);
afterAll(() => testDb.$disconnect());

async function make() {
  const user = await makeUser();
  const { id } = await createApiToken(user.id, { name: "Claude", canWrite: false, areas: ["sleep"], expiresInDays: null }, NOW);
  return { userId: user.id, tokenId: id };
}

/** A consent row (the grant) for a fresh user and client, made directly. */
async function makeGrant() {
  const user = await makeUser();
  const clientId = randomUUID();
  await testDb.oauthClient.create({ data: { id: randomUUID(), clientId, name: "Claude Code" } });
  const now = new Date();
  const consent = await testDb.oauthConsent.create({
    data: { id: randomUUID(), clientId, userId: user.id, scopes: ["mcp:read"], createdAt: now, updatedAt: now },
  });
  return { userId: user.id, grantId: consent.id };
}

describe("mcp audit", () => {
  it("allows 120 calls a minute, then refuses without inserting", async () => {
    const { tokenId } = await make();
    for (let i = 0; i < RATE_PER_MINUTE; i++) expect(await claimCall({ tokenId }, "get_sleep", NOW)).not.toBeNull();
    expect(await claimCall({ tokenId }, "get_sleep", NOW)).toBeNull();
    expect(await testDb.mcpCall.count({ where: { tokenId } })).toBe(RATE_PER_MINUTE);
  });

  it("allows calls again a minute later", async () => {
    const { tokenId } = await make();
    for (let i = 0; i < RATE_PER_MINUTE; i++) await claimCall({ tokenId }, "t", NOW);
    expect(await claimCall({ tokenId }, "t", new Date(NOW.getTime() + 60_001))).not.toBeNull();
  });

  it("never exceeds the limit under concurrency", async () => {
    const { tokenId } = await make();
    const results = await Promise.all(Array.from({ length: 130 }, () => claimCall({ tokenId }, "t", NOW)));
    expect(results.filter(Boolean)).toHaveLength(120);
    expect(await testDb.mcpCall.count({ where: { tokenId } })).toBe(120);
  });

  it("keeps limits separate per token", async () => {
    const a = await make();
    const b = await make();
    for (let i = 0; i < RATE_PER_MINUTE; i++) await claimCall({ tokenId: a.tokenId }, "t", NOW);
    expect(await claimCall({ tokenId: b.tokenId }, "t", NOW)).not.toBeNull();
  });

  it("starts rows as not ok and finishCall sets ok", async () => {
    const { tokenId } = await make();
    const claim = await claimCall({ tokenId }, "t", NOW);
    expect((await testDb.mcpCall.findUniqueOrThrow({ where: { id: claim!.callId } })).ok).toBe(false);
    await finishCall(claim!.callId, true);
    expect((await testDb.mcpCall.findUniqueOrThrow({ where: { id: claim!.callId } })).ok).toBe(true);
  });

  it("lists recent calls newest first, only for the token's owner", async () => {
    const { userId, tokenId } = await make();
    const first = await claimCall({ tokenId }, "first", NOW);
    await claimCall({ tokenId }, "second", new Date(NOW.getTime() + 1000));
    await finishCall(first!.callId, true);
    const list = await recentCalls(userId, { tokenId });
    expect(list.map((c) => c.tool)).toEqual(["second", "first"]);
    expect(list[1]).toEqual({ tool: "first", ok: true, at: NOW });
    expect(await recentCalls(userId, { tokenId }, 1)).toHaveLength(1);
    const other = await makeUser();
    expect(await recentCalls(other.id, { tokenId })).toEqual([]);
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
    await claimCall({ tokenId }, "new", NOW);
    expect((await testDb.mcpCall.findMany({ where: { tokenId } })).map((c) => c.tool)).toEqual(["new"]);
  });

  it("sweeps every token's old rows on a claim, including a revoked token's", async () => {
    const a = await make(), b = await make();
    await testDb.apiToken.update({ where: { id: b.tokenId }, data: { revokedAt: NOW } });
    await testDb.mcpCall.create({ data: { tokenId: b.tokenId, tool: "old", at: new Date(NOW.getTime() - 31 * DAY) } });
    await testDb.mcpCall.create({ data: { tokenId: b.tokenId, tool: "recent", at: new Date(NOW.getTime() - 29 * DAY) } });
    await claimCall({ tokenId: a.tokenId }, "new", NOW);
    expect((await testDb.mcpCall.findMany({ where: { tokenId: b.tokenId } })).map((c) => c.tool)).toEqual(["recent"]);
  });

  it("stores no arguments or results", () => {
    expect(Object.keys(testDb.mcpCall.fields).sort()).toEqual(["at", "id", "oauthGrantId", "ok", "tokenId", "tool"]);
  });

  it("still returns the claim when the sweep fails, and retries the sweep on a later call", async () => {
    const { tokenId } = await make();
    await testDb.mcpCall.create({ data: { tokenId, tool: "old", at: new Date(NOW.getTime() - 31 * DAY) } });
    const spy = vi.spyOn(testDb.mcpCall, "deleteMany").mockRejectedValueOnce(new Error("blip"));
    const claim = await claimCall({ tokenId }, "new", NOW);
    expect(claim).not.toBeNull();
    expect(await testDb.mcpCall.count({ where: { tokenId, tool: "old" } })).toBe(1);
    await claimCall({ tokenId }, "again", new Date(NOW.getTime() + 1000));
    expect(await testDb.mcpCall.count({ where: { tokenId, tool: "old" } })).toBe(0);
    spy.mockRestore();
  });

  it("does not count a call made exactly 60 seconds ago", async () => {
    const { tokenId } = await make();
    await testDb.mcpCall.createMany({ data: Array.from({ length: RATE_PER_MINUTE }, () => ({ tokenId, tool: "t", at: NOW })) });
    expect(await claimCall({ tokenId }, "t", new Date(NOW.getTime() + 60_000))).not.toBeNull();
  });

  it("clamps the recentCalls limit to 1..100", async () => {
    const { userId, tokenId } = await make();
    await testDb.mcpCall.createMany({ data: Array.from({ length: 105 }, (_, i) => ({ tokenId, tool: "t", at: new Date(NOW.getTime() + i) })) });
    expect(await recentCalls(userId, { tokenId }, 500)).toHaveLength(100);
    expect(await recentCalls(userId, { tokenId }, 0)).toHaveLength(1);
    expect(await recentCalls(userId, { tokenId }, -5)).toHaveLength(1);
  });

  it("rate limits a grant on its own, independent of any token", async () => {
    const t = await make();
    const g = await makeGrant();
    for (let i = 0; i < RATE_PER_MINUTE; i++) expect(await claimCall({ grantId: g.grantId }, "t", NOW)).not.toBeNull();
    expect(await claimCall({ grantId: g.grantId }, "t", NOW)).toBeNull();
    expect(await testDb.mcpCall.count({ where: { oauthGrantId: g.grantId } })).toBe(RATE_PER_MINUTE);
    expect(await claimCall({ tokenId: t.tokenId }, "t", NOW)).not.toBeNull();
    expect(await claimCall({ grantId: (await makeGrant()).grantId }, "t", NOW)).not.toBeNull();
  });

  it("never exceeds the limit for a grant under concurrency", async () => {
    const { grantId } = await makeGrant();
    const results = await Promise.all(Array.from({ length: 130 }, () => claimCall({ grantId }, "t", NOW)));
    expect(results.filter(Boolean)).toHaveLength(120);
  });

  it("does not let a token and a grant with the same id share a lock or a budget", async () => {
    expect(callLockKey({ tokenId: "x" })).toBe("mcp:token:x");
    expect(callLockKey({ grantId: "x" })).toBe("mcp:grant:x");
    const { tokenId } = await make();
    await claimCall({ tokenId }, "t", NOW);
    // A grant whose id happens to equal the token's: its 120 rows do not count toward the token, nor the token's toward it.
    await testDb.mcpCall.createMany({ data: Array.from({ length: RATE_PER_MINUTE }, () => ({ oauthGrantId: tokenId, tool: "t", at: NOW })) });
    expect(await claimCall({ grantId: tokenId }, "t", NOW)).toBeNull();
    expect(await claimCall({ tokenId }, "t", NOW)).not.toBeNull();
  });

  it("keeps the budget across a refresh: a new access token of the same grant counts against the same 120", async () => {
    await seedMcpResource();
    const g = await obtainOAuthGrant({ scope: "mcp:read offline_access" });
    const first = (await resolveOAuthAccess(g.accessToken))!;
    for (let i = 0; i < RATE_PER_MINUTE; i++) expect(await claimCall(first.key, "t", NOW)).not.toBeNull();
    const refreshed = await g.refresh(g.refreshToken!);
    expect(refreshed.status).toBe(200);
    const second = (await resolveOAuthAccess((await refreshed.json()).access_token))!;
    expect(second.key).toEqual(first.key);
    expect(await claimCall(second.key, "t", NOW)).toBeNull();
  });

  it("lists a grant's recent calls only for the grant's user, while the consent exists", async () => {
    const { userId, grantId } = await makeGrant();
    await claimCall({ grantId }, "first", NOW);
    await claimCall({ grantId }, "second", new Date(NOW.getTime() + 1000));
    expect((await recentCalls(userId, { grantId })).map((c) => c.tool)).toEqual(["second", "first"]);
    expect(await recentCalls(userId, { grantId }, 1)).toHaveLength(1);
    const other = await makeUser();
    expect(await recentCalls(other.id, { grantId })).toEqual([]);
    // A token's id never reads a grant's rows or the other way round.
    const t = await make();
    await claimCall({ tokenId: t.tokenId }, "tok", NOW);
    expect(await recentCalls(t.userId, { grantId: t.tokenId })).toEqual([]);
    expect(await recentCalls(userId, { tokenId: grantId })).toEqual([]);
    // Revoked (consent deleted): its rows stay until the prune, but are no longer listed.
    await testDb.oauthConsent.delete({ where: { id: grantId } });
    expect(await testDb.mcpCall.count({ where: { oauthGrantId: grantId } })).toBe(2);
    expect(await recentCalls(userId, { grantId })).toEqual([]);
  });

  it("prunes a grant's old rows like a token's, even after the grant is revoked", async () => {
    const { grantId } = await makeGrant();
    await testDb.mcpCall.create({ data: { oauthGrantId: grantId, tool: "old", at: new Date(NOW.getTime() - 31 * DAY) } });
    await testDb.mcpCall.create({ data: { oauthGrantId: grantId, tool: "recent", at: new Date(NOW.getTime() - 29 * DAY) } });
    await testDb.oauthConsent.delete({ where: { id: grantId } });
    await pruneCalls(NOW);
    expect((await testDb.mcpCall.findMany({ where: { oauthGrantId: grantId } })).map((c) => c.tool)).toEqual(["recent"]);
  });

  it("refuses a row with both a token and a grant, and a row with neither", async () => {
    const { tokenId } = await make();
    const { grantId } = await makeGrant();
    await expect(testDb.mcpCall.create({ data: { tokenId, oauthGrantId: grantId, tool: "t" } })).rejects.toThrow(/constraint/i);
    await expect(testDb.mcpCall.create({ data: { tool: "t" } })).rejects.toThrow(/constraint/i);
    await expect(testDb.$executeRaw`INSERT INTO "McpCall" ("id", "tool") VALUES (${randomUUID()}, 't')`).rejects.toThrow(/McpCall_one_owner/);
    expect(await testDb.mcpCall.count()).toBe(0);
  });
});
