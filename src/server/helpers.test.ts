import { afterAll, beforeEach, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.TURNSTILE_SECRET_KEY = "";
  process.env.RESEND_API_KEY = "";
});
vi.mock("@/lib/db", async () => ({ db: (await import("@/test/db")).testDb }));

import { resetDb, testDb } from "@/test/db";
import { obtainOAuthGrant, seedMcpResource } from "@/test/oauth";
import { createApiToken, revokeApiToken } from "./api-tokens";
import { listHelpers } from "./helpers";
import { claimCall, finishCall, type McpCallKey } from "./mcp-audit";
import { revokeOAuthGrant } from "./oauth-grants";

beforeEach(async () => {
  await resetDb();
  await seedMcpResource();
});
afterAll(() => testDb.$disconnect());

const call = async (key: McpCallKey, ok: boolean, at: Date) => finishCall((await claimCall(key, "get_money", at))!.callId, ok);
const connect = async (clientName: string) => {
  const g = await obtainOAuthGrant({ scope: "mcp:read offline_access", clientName });
  return { ...g, grantId: (await testDb.oauthConsent.findFirstOrThrow({ where: { clientId: g.clientId } })).id };
};
const names = async (userId: string) => (await listHelpers(userId)).helpers.map((h) => h.name);

it("says when an assistant last used Fern with a call that worked, and not what for", async () => {
  const g = await connect("Claude Code (fern)"), worked = new Date(Date.now() - 120_000);
  await call({ grantId: g.grantId }, true, worked);
  await call({ grantId: g.grantId }, false, new Date());
  const { helpers } = await listHelpers(g.userId);
  expect(helpers).toEqual([{ id: g.grantId, name: "Claude Code (fern)", kind: "claude", lastUsedAt: worked.toISOString() }]);
  expect(JSON.stringify(helpers)).not.toContain("money");
});
it("never shows one person's assistants to another", async () => {
  const a = await connect("Claude"), b = await connect("Codex");
  await call({ grantId: a.grantId }, true, new Date());
  await createApiToken(a.userId, { name: "Mine", canWrite: false, areas: [], expiresInDays: null });
  expect(await names(a.userId)).toEqual(["Claude", "Mine"]);
  expect((await listHelpers(b.userId)).helpers).toEqual([{ id: b.grantId, name: "Codex", kind: "codex", lastUsedAt: null }]);
});
it("drops an app that is disconnected or disabled, and a token that is revoked or expired", async () => {
  const g = await connect("Claude"), input = { canWrite: false, areas: [] };
  const token = await createApiToken(g.userId, { ...input, name: "Codex", expiresInDays: null });
  await createApiToken(g.userId, { ...input, name: "Old", expiresInDays: 30 }, new Date(Date.now() - 31 * 86_400_000));
  await call({ tokenId: token.id }, true, new Date());
  expect(await names(g.userId)).toEqual(["Claude", "Codex"]);
  await revokeApiToken(g.userId, token.id);
  await testDb.oauthClient.update({ where: { clientId: g.clientId }, data: { disabled: true } });
  expect(await names(g.userId)).toEqual([]);
  await testDb.oauthClient.update({ where: { clientId: g.clientId }, data: { disabled: null } });
  expect(await names(g.userId)).toEqual(["Claude"]);
  await revokeOAuthGrant(g.userId, g.grantId);
  expect(await names(g.userId)).toEqual([]);
});
