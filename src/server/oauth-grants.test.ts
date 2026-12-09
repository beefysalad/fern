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
import { claimCall } from "./mcp-audit";
import { listOAuthGrants, resolveOAuthAccess, revokeOAuthGrant } from "./oauth-grants";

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
    expect(view).toEqual({ id: grant.id, clientName: "Claude Code", canWrite: false, areas: ["money"], createdAt: grant.createdAt, lastUsedAt: null });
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
