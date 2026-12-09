import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { makeUser, resetDb, testDb } from "@/test/db";
vi.mock("@/lib/db", async () => ({ db: (await import("@/test/db")).testDb }));
// The OAuth path has its own tests (oauth-grants.test.ts); here it only shows which bearers reach it.
const oauth = vi.hoisted(() => ({ resolveOAuthAccess: vi.fn(async (): Promise<unknown> => null) }));
vi.mock("./oauth-grants", () => oauth);
import { authenticateBearer, createApiToken, listApiTokens, revokeApiToken } from "./api-tokens";

const NOW = new Date("2026-12-09T12:00:00.000Z");
beforeEach(resetDb);
afterAll(() => testDb.$disconnect());

async function make(opts: Partial<{ canWrite: boolean; expiresInDays: 30 | 90 | null }> = {}) {
  const user = await makeUser();
  const made = await createApiToken(user.id, { name: "Claude", canWrite: false, areas: ["sleep", "money"], expiresInDays: null, ...opts }, NOW);
  return { userId: user.id, ...made };
}

describe("api tokens (server)", () => {
  it("returns the plain token once and stores only its hash", async () => {
    const { id, token } = await make();
    const row = await testDb.apiToken.findUniqueOrThrow({ where: { id } });
    expect(row.tokenHash).not.toBe(token);
    expect(JSON.stringify(row)).not.toContain(token);
    expect(row.prefix).toBe(token.slice(0, 8));
  });

  it("authenticates a valid token", async () => {
    const { userId, id, token } = await make({ canWrite: true });
    expect(await authenticateBearer(token, NOW)).toEqual({ userId, canWrite: true, areas: ["sleep", "money"], key: { tokenId: id } });
  });

  it("sends fern_ bearers only to the token path and everything else only to the OAuth path", async () => {
    const { userId, id, token } = await make();
    const oauthAuth = { userId, canWrite: false, areas: [], key: { grantId: "g" } };
    oauth.resolveOAuthAccess.mockResolvedValue(oauthAuth);
    try {
      expect(await authenticateBearer(token, NOW)).toMatchObject({ key: { tokenId: id } });
      expect(await authenticateBearer("fern_nope", NOW)).toBeNull();
      expect(oauth.resolveOAuthAccess).not.toHaveBeenCalled();
      expect(await authenticateBearer("abcdefghijklmnopqrstuvwxyzABCDEF", NOW)).toBe(oauthAuth);
      expect(oauth.resolveOAuthAccess).toHaveBeenCalledWith("abcdefghijklmnopqrstuvwxyzABCDEF", NOW);
      oauth.resolveOAuthAccess.mockClear();
      expect(await authenticateBearer(null, NOW)).toBeNull();
      expect(await authenticateBearer("", NOW)).toBeNull();
      expect(oauth.resolveOAuthAccess).not.toHaveBeenCalled();
    } finally {
      oauth.resolveOAuthAccess.mockReset();
      oauth.resolveOAuthAccess.mockResolvedValue(null);
    }
  });

  it("rejects garbage, unknown, revoked and expired tokens", async () => {
    const { userId, id, token } = await make();
    for (const bad of [null, "", "Bearer x", "fern_nope", "x".repeat(60)]) expect(await authenticateBearer(bad, NOW)).toBeNull();
    await revokeApiToken(userId, id);
    expect(await authenticateBearer(token, NOW)).toBeNull();
    const short = await make({ expiresInDays: 30 });
    expect(await authenticateBearer(short.token, NOW)).not.toBeNull();
    expect(await authenticateBearer(short.token, new Date("2027-01-09T12:00:01.000Z"))).toBeNull();
  });

  it("does not let another user revoke a token", async () => {
    const { id, token } = await make();
    const other = await makeUser();
    await revokeApiToken(other.id, id);
    expect(await authenticateBearer(token, NOW)).not.toBeNull();
  });

  it("sets lastUsedAt, at most once a minute", async () => {
    const { id, token } = await make();
    await authenticateBearer(token, NOW);
    expect((await testDb.apiToken.findUniqueOrThrow({ where: { id } })).lastUsedAt).toEqual(NOW);
    await authenticateBearer(token, new Date(NOW.getTime() + 30_000));
    expect((await testDb.apiToken.findUniqueOrThrow({ where: { id } })).lastUsedAt).toEqual(NOW);
    const later = new Date(NOW.getTime() + 61_000);
    await authenticateBearer(token, later);
    expect((await testDb.apiToken.findUniqueOrThrow({ where: { id } })).lastUsedAt).toEqual(later);
  });

  it("treats a token deleted between lookup and touch as unknown instead of throwing", async () => {
    const { id, token } = await make();
    const row = await testDb.apiToken.findUniqueOrThrow({ where: { id } });
    await testDb.apiToken.delete({ where: { id } });
    const spy = vi.spyOn(testDb.apiToken, "findUnique").mockResolvedValueOnce(row as never);
    try {
      await expect(authenticateBearer(token, NOW)).resolves.toBeNull();
    } finally {
      spy.mockRestore();
    }
  });

  it("lists a person's tokens without secrets", async () => {
    const { userId } = await make();
    const list = await listApiTokens(userId);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ name: "Claude", canWrite: false, areas: ["sleep", "money"], revokedAt: null, expiresAt: null });
    expect(JSON.stringify(list)).not.toContain("tokenHash");
  });
});
