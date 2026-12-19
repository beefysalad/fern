import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.TURNSTILE_SECRET_KEY = "";
  process.env.RESEND_API_KEY = "";
});
const session = vi.hoisted(() => ({ id: "" as string | null }));
vi.mock("@/lib/db", async () => ({ db: (await import("@/test/db")).testDb }));
vi.mock("@/server/session", () => ({
  requireUser: async () => {
    if (!session.id) throw new Error("NEXT_REDIRECT");
    return { id: session.id };
  },
}));

import { resetDb, testDb } from "@/test/db";
import { obtainOAuthGrant, seedMcpResource } from "@/test/oauth";
import { disconnectUnusedAction, fetchGrantsAction, revokeGrantAction } from "./oauth-grants";

beforeEach(async () => {
  await resetDb();
  await seedMcpResource();
  session.id = null;
});
afterAll(() => testDb.$disconnect());

const consentOf = (clientId: string) => testDb.oauthConsent.findFirstOrThrow({ where: { clientId } });

describe("grant actions", () => {
  it("rejects signed-out callers", async () => {
    await expect(fetchGrantsAction()).rejects.toThrow();
    await expect(revokeGrantAction("x")).rejects.toThrow();
  });

  it("lists only the signed-in user's own grants", async () => {
    const mine = await obtainOAuthGrant({ scope: "mcp:read offline_access", clientName: "Mine" });
    await obtainOAuthGrant({ scope: "mcp:read offline_access", clientName: "Theirs" });
    session.id = mine.userId;
    const list = await fetchGrantsAction();
    expect(list.map((g) => g.clientName)).toEqual(["Mine"]);
  });

  it("revokes the caller's own grant, consent and tokens", async () => {
    const g = await obtainOAuthGrant({ scope: "mcp:read offline_access" });
    const grant = await consentOf(g.clientId);
    session.id = g.userId;
    await expect(revokeGrantAction(grant.id)).resolves.toBe(true);
    expect(await testDb.oauthConsent.count()).toBe(0);
    expect(await testDb.oauthAccessToken.count()).toBe(0);
  });

  it("does not revoke another user's grant, and reports not found without leaking", async () => {
    const theirs = await obtainOAuthGrant({ scope: "mcp:read offline_access" });
    const mine = await obtainOAuthGrant({ scope: "mcp:read offline_access" });
    const grant = await consentOf(theirs.clientId);
    session.id = mine.userId;
    await expect(revokeGrantAction(grant.id)).resolves.toBe(false);
    await expect(revokeGrantAction("no-such-grant")).resolves.toBe(false);
    expect(await testDb.oauthConsent.count({ where: { id: grant.id } })).toBe(1);
    expect(await testDb.oauthAccessToken.count({ where: { clientId: theirs.clientId } })).toBeGreaterThan(0);
  });

  it("rejects an empty or oversized id", async () => {
    session.id = (await obtainOAuthGrant({ scope: "mcp:read offline_access" })).userId;
    await expect(revokeGrantAction("")).rejects.toThrow();
    await expect(revokeGrantAction("a".repeat(200))).rejects.toThrow();
  });

  it("disconnects the caller's own unused connections and reports counts", async () => {
    const mine = await obtainOAuthGrant({ scope: "mcp:read offline_access" });
    const theirs = await obtainOAuthGrant({ scope: "mcp:read offline_access" });
    const old = new Date(Date.now() - 60 * 86_400_000);
    await testDb.oauthConsent.updateMany({ data: { createdAt: old, updatedAt: old } });
    const m = await consentOf(mine.clientId);
    const t = await consentOf(theirs.clientId);
    await expect(disconnectUnusedAction([m.id])).rejects.toThrow();
    session.id = mine.userId;
    await expect(disconnectUnusedAction([m.id, t.id])).resolves.toEqual({ disconnected: 1, kept: 1 });
    expect(await testDb.oauthConsent.count({ where: { id: t.id } })).toBe(1);
  });

  it("rejects an empty list, more than 100 ids, and empty or oversized ids", async () => {
    session.id = (await obtainOAuthGrant({ scope: "mcp:read offline_access" })).userId;
    await expect(disconnectUnusedAction([])).rejects.toThrow();
    await expect(disconnectUnusedAction(Array.from({ length: 101 }, (_, i) => `id${i}`))).rejects.toThrow();
    await expect(disconnectUnusedAction([""])).rejects.toThrow();
    await expect(disconnectUnusedAction(["a".repeat(129)])).rejects.toThrow();
    await expect(disconnectUnusedAction(Array.from({ length: 100 }, (_, i) => `id${i}`))).resolves.toEqual({ disconnected: 0, kept: 100 });
  });
});
