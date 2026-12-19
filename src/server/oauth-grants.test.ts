import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

// Keys a local .env may carry must not switch on Turnstile or email for these requests.
vi.hoisted(() => {
  process.env.TURNSTILE_SECRET_KEY = "";
  process.env.RESEND_API_KEY = "";
});
vi.mock("@/lib/db", async () => ({ db: (await import("@/test/db")).testDb }));

import { resetDb, testDb } from "@/test/db";
import { obtainOAuthGrant, seedMcpResource } from "@/test/oauth";
import { mcpResource } from "@/server/mcp-oauth";
import { authenticateBearer, createApiToken } from "./api-tokens";
import { callLockKey, claimCall } from "./mcp-audit";
import { disconnectUnusedGrants, listOAuthGrants, resolveOAuthAccess, revokeOAuthGrant } from "./oauth-grants";

beforeEach(async () => {
  await resetDb();
  await seedMcpResource();
});
afterAll(() => testDb.$disconnect());

const consentFor = (clientId: string) => testDb.oauthConsent.findFirstOrThrow({ where: { clientId } });

describe("resolveOAuthAccess", () => {
  it("maps a valid token to McpAuth keyed by the consent row, with the approved scopes", async () => {
    const g = await obtainOAuthGrant({ scope: "mcp:read mcp:write area:sleep area:vault offline_access" });
    const grant = await consentFor(g.clientId);
    expect(await resolveOAuthAccess(g.accessToken)).toEqual({
      userId: g.userId,
      canWrite: true,
      areas: ["sleep", "vault"],
      key: { grantId: grant.id },
    });
    // authenticateBearer sends anything that is not a fern_ token here.
    expect(await authenticateBearer(g.accessToken)).toEqual(await resolveOAuthAccess(g.accessToken));
  });

  it("gives a read-only grant canWrite false, and a grant with no area scopes no areas", async () => {
    const g = await obtainOAuthGrant({ scope: "mcp:read offline_access" });
    expect(await resolveOAuthAccess(g.accessToken)).toMatchObject({ canWrite: false, areas: [] });
  });

  it("uses only scopes both the token and the current consent carry", async () => {
    const g = await obtainOAuthGrant({ scope: "mcp:read mcp:write area:money offline_access" });
    const grant = await consentFor(g.clientId);
    await testDb.oauthConsent.update({ where: { id: grant.id }, data: { scopes: ["mcp:read", "offline_access"] } });
    expect(await resolveOAuthAccess(g.accessToken)).toMatchObject({ canWrite: false, areas: [] });
  });

  it("refuses a token without mcp:read", async () => {
    const g = await obtainOAuthGrant({ scope: "mcp:read offline_access" });
    await testDb.oauthAccessToken.updateMany({ where: { clientId: g.clientId }, data: { scopes: ["offline_access"] } });
    expect(await resolveOAuthAccess(g.accessToken)).toBeNull();
  });

  it("returns null for an expired, revoked, unknown or empty token", async () => {
    const g = await obtainOAuthGrant({ scope: "mcp:read offline_access" });
    const row = await testDb.oauthAccessToken.findFirstOrThrow({ where: { clientId: g.clientId } });
    expect(await resolveOAuthAccess(g.accessToken, new Date(row.expiresAt.getTime() - 1000))).not.toBeNull();
    expect(await resolveOAuthAccess(g.accessToken, new Date(row.expiresAt.getTime()))).toBeNull();
    expect(await resolveOAuthAccess(g.accessToken, new Date(row.expiresAt.getTime() + 1000))).toBeNull();
    for (const bad of ["", "garbage", g.accessToken + "x", "x".repeat(5000)]) expect(await resolveOAuthAccess(bad)).toBeNull();
    await testDb.oauthAccessToken.update({ where: { id: row.id }, data: { revoked: new Date() } });
    expect(await resolveOAuthAccess(g.accessToken)).toBeNull();
  });

  it("refuses a token whose stored resources do not include /api/mcp", async () => {
    const g = await obtainOAuthGrant({ scope: "mcp:read offline_access" });
    const row = await testDb.oauthAccessToken.findFirstOrThrow({ where: { clientId: g.clientId } });
    expect(row.resources).toEqual([mcpResource()]);
    for (const resources of [[], ["https://elsewhere.example/api/mcp"], [`${mcpResource()}/x`]]) {
      await testDb.oauthAccessToken.update({ where: { id: row.id }, data: { resources } });
      expect(await resolveOAuthAccess(g.accessToken), JSON.stringify(resources)).toBeNull();
    }
  });

  it("refuses a token issued without resource= (whatever the provider stored for it)", async () => {
    const g = await obtainOAuthGrant({ scope: "mcp:read offline_access", resource: null });
    const row = await testDb.oauthAccessToken.findFirstOrThrow({ where: { clientId: g.clientId } });
    expect(row.resources).not.toContain(mcpResource());
    expect(await resolveOAuthAccess(g.accessToken)).toBeNull();
  });

  it("returns null once the client is disabled or deleted, or the consent is gone", async () => {
    const a = await obtainOAuthGrant({ scope: "mcp:read offline_access" });
    await testDb.oauthClient.update({ where: { clientId: a.clientId }, data: { disabled: true } });
    expect(await resolveOAuthAccess(a.accessToken)).toBeNull();

    const b = await obtainOAuthGrant({ scope: "mcp:read offline_access" });
    await testDb.oauthConsent.deleteMany({ where: { clientId: b.clientId } });
    expect(await resolveOAuthAccess(b.accessToken)).toBeNull();
  });

  it("survives signing out of Fern: the grant is not tied to the browser session", async () => {
    const g = await obtainOAuthGrant({ scope: "mcp:read offline_access" });
    await testDb.session.deleteMany({ where: { userId: g.userId } });
    // A refreshed token keeps working with no session at all.
    const refreshed = await g.refresh(g.refreshToken!);
    expect(refreshed.status).toBe(200);
    const next = (await refreshed.json()).access_token as string;
    expect(await resolveOAuthAccess(next)).toMatchObject({ userId: g.userId });
  });

  it("keeps the grant id across a refresh and across approving again", async () => {
    const g = await obtainOAuthGrant({ scope: "mcp:read offline_access" });
    const first = await resolveOAuthAccess(g.accessToken);
    const refreshed = await (await g.refresh(g.refreshToken!)).json();
    expect((await resolveOAuthAccess(refreshed.access_token))?.key).toEqual(first?.key);
    const again = await g.reapprove("mcp:read mcp:write offline_access");
    expect(await resolveOAuthAccess(again.accessToken)).toMatchObject({ key: first?.key, canWrite: true });
  });
});

describe("revokeOAuthGrant", () => {
  it("deletes the consent and every token for that client: the next call and a refresh both fail", async () => {
    const g = await obtainOAuthGrant({ scope: "mcp:read mcp:write area:pages offline_access" });
    const other = await obtainOAuthGrant({ scope: "mcp:read offline_access" });
    const grant = await consentFor(g.clientId);
    expect(await resolveOAuthAccess(g.accessToken)).not.toBeNull();

    // Someone else cannot revoke it.
    expect(await revokeOAuthGrant(other.userId, grant.id)).toBe(false);
    expect(await resolveOAuthAccess(g.accessToken)).not.toBeNull();

    expect(await revokeOAuthGrant(g.userId, grant.id)).toBe(true);
    expect(await resolveOAuthAccess(g.accessToken)).toBeNull();
    expect((await g.refresh(g.refreshToken!)).status).toBe(400);
    expect(await testDb.oauthConsent.count({ where: { clientId: g.clientId } })).toBe(0);
    expect(await testDb.oauthAccessToken.count({ where: { clientId: g.clientId } })).toBe(0);
    expect(await testDb.oauthRefreshToken.count({ where: { clientId: g.clientId } })).toBe(0);
    // The other grant is untouched.
    expect(await resolveOAuthAccess(other.accessToken)).not.toBeNull();
    expect(await revokeOAuthGrant(g.userId, grant.id)).toBe(false);
  });
});

describe("listOAuthGrants", () => {
  it("lists each approved app with its access and last use, and no token values", async () => {
    const g = await obtainOAuthGrant({ scope: "mcp:read area:money offline_access", clientName: "Claude Code" });
    const grant = await consentFor(g.clientId);
    // Another user's grant is not listed.
    await obtainOAuthGrant({ scope: "mcp:read offline_access" });

    let [view] = await listOAuthGrants(g.userId);
    expect(view).toEqual({
      id: grant.id,
      clientName: "Claude Code",
      named: true,
      canWrite: false,
      areas: ["money"],
      createdAt: grant.createdAt,
      approvedAt: new Date(Math.max(grant.createdAt.getTime(), grant.updatedAt.getTime())),
      lastUsedAt: null,
      via: ["this computer"],
    });
    expect(await listOAuthGrants(g.userId)).toHaveLength(1);

    const at = new Date("2026-12-09T12:00:00.000Z");
    await claimCall({ grantId: grant.id }, "get_money", new Date(at.getTime() - 5000));
    await claimCall({ grantId: grant.id }, "get_money", at);
    [view] = await listOAuthGrants(g.userId);
    expect(view.lastUsedAt).toEqual(at);
    expect(JSON.stringify(view)).not.toContain(g.accessToken);
  });

  it("is empty for a user with only fern_ tokens", async () => {
    const g = await obtainOAuthGrant({ scope: "mcp:read offline_access" });
    await testDb.oauthConsent.deleteMany();
    await createApiToken(g.userId, { name: "t", canWrite: false, areas: [], expiresInDays: null });
    expect(await listOAuthGrants(g.userId)).toEqual([]);
  });
});

describe("listOAuthGrants: names, approval time and return addresses", () => {
  const viaFor = async (redirectUris: string[]) => {
    const g = await obtainOAuthGrant({ scope: "mcp:read offline_access" });
    await testDb.oauthClient.update({ where: { clientId: g.clientId }, data: { redirectUris } });
    return (await listOAuthGrants(g.userId))[0].via;
  };

  it("keeps pure loopback, pure hosted and mixed return addresses apart", async () => {
    expect(await viaFor(["http://127.0.0.1:1/cb", "http://localhost:2/cb", "http://[::1]:3/cb"])).toEqual(["this computer"]);
    expect(await viaFor(["https://claude.ai/api/mcp/auth_callback", "https://claude.ai/other"])).toEqual(["claude.ai"]);
    expect(await viaFor(["https://b.example/cb", "https://A.example/cb"])).toEqual(["a.example", "b.example"]);
    expect(await viaFor(["https://claude.ai/cb", "http://127.0.0.1:1/cb"])).toEqual(["claude.ai", "this computer"]);
  });

  it("ignores invalid return addresses", async () => {
    expect(await viaFor(["not a url", "", "javascript:alert(1)", "cursor://anysphere/cb"])).toEqual([]);
    expect(await viaFor(["not a url", "https://claude.ai/cb"])).toEqual(["claude.ai"]);
  });

  it("marks an app with no name as unnamed, and approvedAt follows a later re-approval", async () => {
    const g = await obtainOAuthGrant({ scope: "mcp:read offline_access" });
    await testDb.oauthClient.update({ where: { clientId: g.clientId }, data: { name: "  " } });
    const grant = await consentFor(g.clientId);
    const old = new Date("2026-01-01T00:00:00.000Z");
    const later = new Date("2026-02-01T00:00:00.000Z");
    await testDb.oauthConsent.update({ where: { id: grant.id }, data: { createdAt: old, updatedAt: later } });
    const [view] = await listOAuthGrants(g.userId);
    expect(view).toMatchObject({ clientName: "An app", named: false, createdAt: old, approvedAt: later });
  });
});

describe("disconnectUnusedGrants", () => {
  const DAY = 86_400_000;
  const daysAgo = (d: number) => new Date(Date.now() - d * DAY);
  const age = (grantId: string, days: number) =>
    testDb.oauthConsent.update({ where: { id: grantId }, data: { createdAt: daysAgo(days), updatedAt: daysAgo(days) } });
  const callAt = (grantId: string, at: Date, ok = true) => testDb.mcpCall.create({ data: { oauthGrantId: grantId, tool: "get_today", at, ok } });
  const tokens = (clientId: string) => testDb.oauthAccessToken.count({ where: { clientId } });

  it("disconnects an old grant with no calls: consent and tokens gone, access and refresh fail", async () => {
    const g = await obtainOAuthGrant({ scope: "mcp:read offline_access" });
    const grant = await consentFor(g.clientId);
    await age(grant.id, 60);
    expect(await disconnectUnusedGrants(g.userId, [grant.id])).toEqual({ disconnected: 1, kept: 0 });
    expect(await resolveOAuthAccess(g.accessToken)).toBeNull();
    expect((await g.refresh(g.refreshToken!)).status).toBe(400);
    expect(await testDb.oauthConsent.count({ where: { clientId: g.clientId } })).toBe(0);
    expect(await tokens(g.clientId)).toBe(0);
    expect(await testDb.oauthRefreshToken.count({ where: { clientId: g.clientId } })).toBe(0);
  });

  it("uses a strict cutoff: approved exactly at it is kept, a millisecond before it goes", async () => {
    const g = await obtainOAuthGrant({ scope: "mcp:read offline_access" });
    const grant = await consentFor(g.clientId);
    const now = new Date("2026-12-20T12:00:00.000Z");
    const cutoff = new Date(now.getTime() - 30 * DAY);
    await testDb.oauthConsent.update({ where: { id: grant.id }, data: { createdAt: cutoff, updatedAt: cutoff } });
    expect(await disconnectUnusedGrants(g.userId, [grant.id], now)).toEqual({ disconnected: 0, kept: 1 });
    const before = new Date(cutoff.getTime() - 1);
    await testDb.oauthConsent.update({ where: { id: grant.id }, data: { createdAt: before, updatedAt: before } });
    expect(await disconnectUnusedGrants(g.userId, [grant.id], now)).toEqual({ disconnected: 1, kept: 0 });
  });

  it("keeps a grant created long ago but approved again recently", async () => {
    const g = await obtainOAuthGrant({ scope: "mcp:read offline_access" });
    const grant = await consentFor(g.clientId);
    await testDb.oauthConsent.update({ where: { id: grant.id }, data: { createdAt: daysAgo(90), updatedAt: daysAgo(2) } });
    expect(await disconnectUnusedGrants(g.userId, [grant.id])).toEqual({ disconnected: 0, kept: 1 });
    expect(await resolveOAuthAccess(g.accessToken)).not.toBeNull();
  });

  it("keeps an old grant with a recent call, successful or failed; a call at the cutoff still counts", async () => {
    for (const ok of [true, false]) {
      const g = await obtainOAuthGrant({ scope: "mcp:read offline_access" });
      const grant = await consentFor(g.clientId);
      await age(grant.id, 90);
      await callAt(grant.id, daysAgo(3), ok);
      expect(await disconnectUnusedGrants(g.userId, [grant.id])).toEqual({ disconnected: 0, kept: 1 });
    }
    const g = await obtainOAuthGrant({ scope: "mcp:read offline_access" });
    const grant = await consentFor(g.clientId);
    const now = new Date("2026-12-20T12:00:00.000Z");
    await testDb.oauthConsent.update({ where: { id: grant.id }, data: { createdAt: daysAgo(900), updatedAt: daysAgo(900) } });
    await callAt(grant.id, new Date(now.getTime() - 30 * DAY));
    expect(await disconnectUnusedGrants(g.userId, [grant.id], now)).toEqual({ disconnected: 0, kept: 1 });
    await testDb.mcpCall.deleteMany({ where: { oauthGrantId: grant.id } });
    await callAt(grant.id, new Date(now.getTime() - 30 * DAY - 1));
    expect(await disconnectUnusedGrants(g.userId, [grant.id], now)).toEqual({ disconnected: 1, kept: 0 });
  });

  it("disconnects an old grant whose only audit rows are stale, and leaves another grant's calls alone", async () => {
    const g = await obtainOAuthGrant({ scope: "mcp:read offline_access" });
    const grant = await consentFor(g.clientId);
    await age(grant.id, 90);
    await callAt(grant.id, daysAgo(45));
    await callAt(grant.id, daysAgo(40), false);
    expect(await disconnectUnusedGrants(g.userId, [grant.id])).toEqual({ disconnected: 1, kept: 0 });
  });

  it("counts foreign, missing and repeated ids without revealing which; each id is handled once", async () => {
    const mine = await obtainOAuthGrant({ scope: "mcp:read offline_access" });
    const theirs = await obtainOAuthGrant({ scope: "mcp:read offline_access" });
    const m = await consentFor(mine.clientId);
    const t = await consentFor(theirs.clientId);
    await age(m.id, 60);
    await age(t.id, 60);
    const result = await disconnectUnusedGrants(mine.userId, [m.id, m.id, t.id, "nope", ""]);
    expect(result).toEqual({ disconnected: 1, kept: 3 });
    expect(await testDb.oauthConsent.count({ where: { id: t.id } })).toBe(1);
    expect(await resolveOAuthAccess(theirs.accessToken)).not.toBeNull();
    expect(await disconnectUnusedGrants(mine.userId, [])).toEqual({ disconnected: 0, kept: 0 });
  });

  it("keeps both when the user has two consents for one client and only one is selected", async () => {
    const g = await obtainOAuthGrant({ scope: "mcp:read offline_access" });
    const grant = await consentFor(g.clientId);
    await age(grant.id, 60);
    await testDb.oauthConsent.create({
      data: { id: "sibling-old", clientId: g.clientId, userId: g.userId, scopes: ["mcp:read"], createdAt: daysAgo(60), updatedAt: daysAgo(60) },
    });
    expect(await disconnectUnusedGrants(g.userId, [grant.id])).toEqual({ disconnected: 0, kept: 1 });
    expect(await resolveOAuthAccess(g.accessToken)).not.toBeNull();
    expect(await testDb.oauthConsent.count({ where: { clientId: g.clientId } })).toBe(2);
  });

  it("keeps both when both consents for one client are selected, counting both as kept", async () => {
    const g = await obtainOAuthGrant({ scope: "mcp:read offline_access" });
    const grant = await consentFor(g.clientId);
    await age(grant.id, 60);
    await testDb.oauthConsent.create({
      data: { id: "sibling-old", clientId: g.clientId, userId: g.userId, scopes: ["mcp:read"], createdAt: daysAgo(60), updatedAt: daysAgo(60) },
    });
    expect(await disconnectUnusedGrants(g.userId, [grant.id, "sibling-old"])).toEqual({ disconnected: 0, kept: 2 });
    expect(await testDb.oauthConsent.count({ where: { clientId: g.clientId } })).toBe(2);
    expect(await tokens(g.clientId)).toBeGreaterThan(0);
  });

  it("does not undo other ids when one cannot be handled", async () => {
    const a = await obtainOAuthGrant({ scope: "mcp:read offline_access" });
    const b = await obtainOAuthGrant({ scope: "mcp:read offline_access", email: a.userId + "@x.test" });
    const ga = await consentFor(a.clientId);
    await age(ga.id, 60);
    // A foreign id between two of mine changes nothing about the others.
    const gb = await consentFor(b.clientId);
    await age(gb.id, 60);
    expect(await disconnectUnusedGrants(a.userId, [gb.id, ga.id])).toEqual({ disconnected: 1, kept: 1 });
  });

  it("keeps the grant when a tool call holding the grant's lock wins the race", async () => {
    const g = await obtainOAuthGrant({ scope: "mcp:read offline_access" });
    const grant = await consentFor(g.clientId);
    await age(grant.id, 90);

    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let locked!: () => void;
    const hasLock = new Promise<void>((r) => (locked = r));
    // Same steps as claimCall: take the grant's lock, then record the call; commit only when released.
    const claim = testDb.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${callLockKey({ grantId: grant.id })}))`;
        await tx.mcpCall.create({ data: { oauthGrantId: grant.id, tool: "get_today", at: new Date() } });
        locked();
        await gate;
      },
      { timeout: 15_000 },
    );
    await hasLock;
    let settled = false;
    const bulk = disconnectUnusedGrants(g.userId, [grant.id]).finally(() => (settled = true));
    await new Promise((r) => setTimeout(r, 300));
    expect(settled).toBe(false);
    release();
    await claim;
    expect(await bulk).toEqual({ disconnected: 0, kept: 1 });
    expect(await resolveOAuthAccess(g.accessToken)).not.toBeNull();
    expect(await testDb.oauthConsent.count({ where: { id: grant.id } })).toBe(1);
  });

  it("keeps the grant when it is re-approved in an open transaction that holds the consent row lock", async () => {
    const g = await obtainOAuthGrant({ scope: "mcp:read offline_access" });
    const grant = await consentFor(g.clientId);
    await age(grant.id, 90);

    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let locked!: () => void;
    const hasLock = new Promise<void>((r) => (locked = r));
    // The provider re-approves in place: updatedAt moves to now, and the row stays locked until it commits.
    const reapprove = testDb.$transaction(
      async (tx) => {
        await tx.oauthConsent.update({ where: { id: grant.id }, data: { updatedAt: new Date() } });
        locked();
        await gate;
      },
      { timeout: 15_000 },
    );
    await hasLock;
    let settled = false;
    const bulk = disconnectUnusedGrants(g.userId, [grant.id]).finally(() => (settled = true));
    // Wait until some other session is blocked on a row lock (not a fixed sleep), within a limit.
    let waiting = 0;
    for (let i = 0; i < 100 && waiting === 0; i++) {
      const [{ n }] = await testDb.$queryRaw<{ n: number }[]>`
        SELECT count(*)::int AS n FROM pg_locks WHERE NOT granted AND locktype = 'transactionid' AND pid <> pg_backend_pid()`;
      waiting = n;
      if (waiting === 0) await new Promise((r) => setTimeout(r, 20));
    }
    expect(waiting).toBeGreaterThan(0);
    expect(settled).toBe(false);
    release();
    await reapprove;
    expect(await bulk).toEqual({ disconnected: 0, kept: 1 });
    expect(await testDb.oauthConsent.count({ where: { id: grant.id } })).toBe(1);
    expect(await tokens(g.clientId)).toBeGreaterThan(0);
    expect(await resolveOAuthAccess(g.accessToken)).not.toBeNull();
  });
});
