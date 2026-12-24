import { readFileSync } from "node:fs";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

// Keys a local .env may carry must not switch on Turnstile or email for these requests.
vi.hoisted(() => {
  process.env.TURNSTILE_SECRET_KEY = "";
  process.env.RESEND_API_KEY = "";
});
vi.mock("@/lib/db", async () => ({ db: (await import("@/test/db")).testDb }));

import { authenticateBearer, createApiToken } from "@/server/api-tokens";
import { mcpResource } from "@/server/mcp-oauth";
import { resolveOAuthAccess } from "@/server/oauth-grants";
import { resetDb, testDb } from "@/test/db";
import { obtainOAuthGrant, seedMcpResource } from "@/test/oauth";

// What the resource and every registered app held before Projects existed.
const OLD = ["mcp:read", "mcp:write", "area:sleep", "area:money", "area:vault", "area:pages", "offline_access"];
const NEW = [...OLD, "area:projects"];
const OLD_AREAS = ["sleep", "money", "vault", "pages"];

const migration = () => readFileSync(new URL("../../prisma/migrations/20261224100000_projects_area/migration.sql", import.meta.url), "utf8");
const updates = () => migration().split(";").map((s) => s.trim()).filter((s) => /^UPDATE\b/.test(s));
async function upgrade() {
  const statements = updates();
  expect(statements).toHaveLength(2);
  for (const sql of statements) await testDb.$executeRawUnsafe(sql);
}

const setClientScopes = (clientId: string, scopes: string[]) => testDb.oauthClient.update({ where: { clientId }, data: { scopes } });
const clientScopes = async (clientId: string) => (await testDb.oauthClient.findUniqueOrThrow({ where: { clientId } })).scopes;
const resourceScopes = async () => (await testDb.oauthResource.findUniqueOrThrow({ where: { identifier: mcpResource() } })).allowedScopes;

/** An app that registered and was approved for everything before the upgrade. */
async function oldApp(scopes = OLD) {
  const asked = scopes.join(" ");
  const app = await obtainOAuthGrant({ scope: asked, requested: asked });
  await setClientScopes(app.clientId, scopes);
  return app;
}

beforeEach(async () => {
  await resetDb();
  await seedMcpResource();
  await testDb.oauthResource.update({ where: { identifier: mcpResource() }, data: { allowedScopes: OLD } });
});
afterAll(() => testDb.$disconnect());

describe("upgrading connections for the Projects permission", () => {
  it("lets the resource and an app with every older scope ask for projects, adding it once however often it runs", async () => {
    const app = await oldApp();
    await upgrade();
    expect(await resourceScopes()).toEqual(NEW);
    expect(await clientScopes(app.clientId)).toEqual(NEW);
    await upgrade();
    expect(await resourceScopes()).toEqual(NEW);
    expect(await clientScopes(app.clientId)).toEqual(NEW);
  });

  it("leaves narrower apps alone, and they still cannot ask for projects", async () => {
    const readOnly = await oldApp(["mcp:read"]);
    const noWrite = await oldApp(OLD.filter((s) => s !== "mcp:write"));
    const noPages = await oldApp(OLD.filter((s) => s !== "area:pages"));
    await upgrade();
    expect(await clientScopes(readOnly.clientId)).toEqual(["mcp:read"]);
    expect(await clientScopes(noWrite.clientId)).not.toContain("area:projects");
    expect(await clientScopes(noPages.clientId)).not.toContain("area:projects");
    await expect(readOnly.reapprove("mcp:read area:projects", "mcp:read area:projects")).rejects.toThrow(/invalid_scope/);
  });

  it("lets an app registered before it reconnect and be granted projects, which was refused until then", async () => {
    const app = await oldApp();
    await expect(app.reapprove(NEW.join(" "), NEW.join(" "))).rejects.toThrow(/invalid_scope/);
    await upgrade();
    const again = await app.reapprove(NEW.join(" "), NEW.join(" "));
    expect(await resolveOAuthAccess(again.accessToken)).toMatchObject({ userId: app.userId, canWrite: true, areas: [...OLD_AREAS, "projects"] });
    // The token from before the reconnect was not issued for projects, so it still has none.
    expect((await resolveOAuthAccess(app.accessToken))?.areas).toEqual(OLD_AREAS);
  });

  it("gives an app that asks for projects nothing unless the owner allows it", async () => {
    const app = await oldApp();
    await upgrade();
    const again = await app.reapprove(OLD.join(" "), NEW.join(" "));
    expect((await resolveOAuthAccess(again.accessToken))?.areas).toEqual(OLD_AREAS);
    const consent = await testDb.oauthConsent.findFirstOrThrow({ where: { clientId: app.clientId } });
    expect(consent.scopes).not.toContain("area:projects");
  });

  it("changes no grant or token made before it, and a refresh cannot widen one", async () => {
    const app = await oldApp();
    const { token } = await createApiToken(app.userId, { name: "Laptop", canWrite: true, areas: ["sleep", "money", "vault", "pages"], expiresInDays: null });
    const held = async () => ({
      consents: await testDb.oauthConsent.findMany(),
      access: await testDb.oauthAccessToken.findMany(),
      refresh: await testDb.oauthRefreshToken.findMany(),
      tokens: await testDb.apiToken.findMany(),
    });
    const before = await held();
    await upgrade();
    expect(await held()).toEqual(before);
    expect((await resolveOAuthAccess(app.accessToken))?.areas).toEqual(OLD_AREAS);
    expect((await authenticateBearer(token))?.areas).toEqual(OLD_AREAS);

    expect((await app.refresh(app.refreshToken!, NEW.join(" "))).status).toBe(400);
    const refreshed = await app.refresh(app.refreshToken!);
    expect(refreshed.status).toBe(200);
    expect((await resolveOAuthAccess((await refreshed.json()).access_token))?.areas).toEqual(OLD_AREAS);
  });
});
