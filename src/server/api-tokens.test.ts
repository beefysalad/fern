import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { makeUser, resetDb, testDb } from "@/test/db";
vi.mock("@/lib/db", async () => ({ db: (await import("@/test/db")).testDb }));
import { authenticateToken, createApiToken, listApiTokens, revokeApiToken } from "./api-tokens";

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
    expect(await authenticateToken(token, NOW)).toEqual({ tokenId: id, userId, canWrite: true, areas: ["sleep", "money"] });
  });

  it("rejects garbage, unknown, revoked and expired tokens", async () => {
    const { userId, id, token } = await make();
    for (const bad of [null, "", "Bearer x", "fern_nope", "x".repeat(60)]) expect(await authenticateToken(bad, NOW)).toBeNull();
    await revokeApiToken(userId, id);
    expect(await authenticateToken(token, NOW)).toBeNull();
    const short = await make({ expiresInDays: 30 });
    expect(await authenticateToken(short.token, NOW)).not.toBeNull();
    expect(await authenticateToken(short.token, new Date("2027-01-09T12:00:01.000Z"))).toBeNull();
  });

  it("does not let another user revoke a token", async () => {
    const { id, token } = await make();
    const other = await makeUser();
    await revokeApiToken(other.id, id);
    expect(await authenticateToken(token, NOW)).not.toBeNull();
  });

  it("sets lastUsedAt, at most once a minute", async () => {
    const { id, token } = await make();
    await authenticateToken(token, NOW);
    expect((await testDb.apiToken.findUniqueOrThrow({ where: { id } })).lastUsedAt).toEqual(NOW);
    await authenticateToken(token, new Date(NOW.getTime() + 30_000));
    expect((await testDb.apiToken.findUniqueOrThrow({ where: { id } })).lastUsedAt).toEqual(NOW);
    const later = new Date(NOW.getTime() + 61_000);
    await authenticateToken(token, later);
    expect((await testDb.apiToken.findUniqueOrThrow({ where: { id } })).lastUsedAt).toEqual(later);
  });

  it("treats a token deleted between lookup and touch as unknown instead of throwing", async () => {
    const { id, token } = await make();
    const row = await testDb.apiToken.findUniqueOrThrow({ where: { id } });
    await testDb.apiToken.delete({ where: { id } });
    const spy = vi.spyOn(testDb.apiToken, "findUnique").mockResolvedValueOnce(row as never);
    try {
      await expect(authenticateToken(token, NOW)).resolves.toBeNull();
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
