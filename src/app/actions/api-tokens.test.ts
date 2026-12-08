import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeUser, resetDb, testDb } from "@/test/db";

const session = vi.hoisted(() => ({ id: "" as string | null }));
vi.mock("@/lib/db", async () => ({ db: (await import("@/test/db")).testDb }));
vi.mock("@/server/session", () => ({
  requireUser: async () => {
    if (!session.id) throw new Error("NEXT_REDIRECT");
    return { id: session.id };
  },
}));
import { createTokenAction, listTokensAction, revokeTokenAction, tokenActivityAction } from "./api-tokens";

const ok = { name: "Claude", canWrite: false, areas: ["sleep", "money"] as const, expiresInDays: null };
const input = (over: Record<string, unknown> = {}) => ({ ...ok, areas: [...ok.areas], ...over }) as Parameters<typeof createTokenAction>[0];

beforeEach(async () => {
  await resetDb();
  session.id = (await makeUser()).id;
});

describe("token actions", () => {
  it("rejects signed-out callers and writes nothing", async () => {
    session.id = null;
    await expect(createTokenAction(input())).rejects.toThrow();
    await expect(listTokensAction()).rejects.toThrow();
    await expect(revokeTokenAction("x")).rejects.toThrow();
    await expect(tokenActivityAction("x")).rejects.toThrow();
    expect(await testDb.apiToken.count()).toBe(0);
  });

  it("creates for the session user, trims and dedupes, returns the plain token once", async () => {
    const r = await createTokenAction(input({ name: "  Laptop  ", areas: ["sleep", "sleep", "vault"], expiresInDays: 30, canWrite: true }));
    expect(r.token.startsWith("fern_")).toBe(true);
    const row = await testDb.apiToken.findUniqueOrThrow({ where: { id: r.id } });
    expect(row).toMatchObject({ userId: session.id, name: "Laptop", canWrite: true, areas: ["sleep", "vault"] });
    expect(row.expiresAt).not.toBeNull();
    expect(row.tokenHash).not.toBe(r.token);
  });

  it("allows an empty area list", async () => {
    const r = await createTokenAction(input({ areas: [] }));
    expect((await testDb.apiToken.findUniqueOrThrow({ where: { id: r.id } })).areas).toEqual([]);
  });

  it.each([
    ["empty name", { name: "" }],
    ["blank name", { name: "   " }],
    ["61-character name", { name: "a".repeat(61) }],
    ["unknown area", { areas: ["sleep", "email"] }],
    ["bad expiry", { expiresInDays: 7 }],
    ["non-boolean canWrite", { canWrite: "yes" }],
  ])("rejects %s and writes nothing", async (_n, over) => {
    await expect(createTokenAction(input(over))).rejects.toThrow();
    expect(await testDb.apiToken.count()).toBe(0);
  });

  it("accepts a 60-character name", async () => {
    await expect(createTokenAction(input({ name: "a".repeat(60) }))).resolves.toHaveProperty("id");
  });

  it("lists only my tokens, without hash or token", async () => {
    const mine = await createTokenAction(input());
    const other = await makeUser();
    await testDb.apiToken.create({ data: { userId: other.id, name: "Theirs", tokenHash: "h2", prefix: "fern_zzz", canWrite: false, areas: [] } });
    const list = await listTokensAction();
    expect(list.map((t) => t.id)).toEqual([mine.id]);
    expect(JSON.stringify(list)).not.toMatch(/tokenHash|"token"|h2/);
    expect(list[0]).not.toHaveProperty("tokenHash");
  });

  it("revoke and activity on another user's token change and reveal nothing", async () => {
    const other = await makeUser();
    const theirs = await testDb.apiToken.create({ data: { userId: other.id, name: "Theirs", tokenHash: "h3", prefix: "fern_yyy", canWrite: false, areas: [] } });
    await testDb.mcpCall.create({ data: { tokenId: theirs.id, tool: "list_tasks", ok: true } });
    await revokeTokenAction(theirs.id);
    expect((await testDb.apiToken.findUniqueOrThrow({ where: { id: theirs.id } })).revokedAt).toBeNull();
    expect(await tokenActivityAction(theirs.id)).toEqual([]);
  });

  it("revokes my own token and reads its activity newest first", async () => {
    const mine = await createTokenAction(input());
    await testDb.mcpCall.create({ data: { tokenId: mine.id, tool: "a", ok: true, at: new Date("2026-01-01") } });
    await testDb.mcpCall.create({ data: { tokenId: mine.id, tool: "b", ok: false, at: new Date("2026-01-02") } });
    expect((await tokenActivityAction(mine.id)).map((c) => c.tool)).toEqual(["b", "a"]);
    await revokeTokenAction(mine.id);
    expect((await testDb.apiToken.findUniqueOrThrow({ where: { id: mine.id } })).revokedAt).not.toBeNull();
  });
});
