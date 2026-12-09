import { createHash, randomBytes } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.TURNSTILE_SECRET_KEY = "";
  process.env.RESEND_API_KEY = "";
});
const request = vi.hoisted(() => ({ cookie: "" }));
vi.mock("@/lib/db", async () => ({ db: (await import("@/test/db")).testDb }));
// The actions read the session and pass it on to the provider through the request headers.
vi.mock("next/headers", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/headers")>()),
  headers: async () => new Headers(request.cookie ? { cookie: request.cookie } : {}),
  cookies: async () => ({ get: () => undefined, getAll: () => [], set: () => {}, has: () => false }),
}));

import { auth } from "@/lib/auth";
import { MCP_SCOPES } from "@/lib/fern/mcp-scopes";
import { resetDb, testDb } from "@/test/db";
import { seedMcpResource } from "@/test/oauth";
import { allowConsentAction, denyConsentAction } from "./oauth-consent";
import { loadConsentRequest } from "@/server/oauth-consent";

const ORIGIN = new URL(process.env.BETTER_AUTH_URL!).origin;
const ISSUER = `${ORIGIN}/api/auth`;
const RESOURCE = `${ORIGIN}/api/mcp`;
const LOOPBACK = "http://127.0.0.1:53682/callback";

beforeEach(async () => {
  await resetDb();
  await seedMcpResource();
  request.cookie = "";
});
afterAll(() => testDb.$disconnect());

async function consentRequest(scope = [...MCP_SCOPES, "offline_access"].join(" ")) {
  const signUp = await auth.api.signUpEmail({
    body: { name: "Consent User", email: "consent@fern.test", password: "correct horse battery" },
    headers: new Headers({ origin: ORIGIN }),
    returnHeaders: true,
  });
  const cookie = signUp.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  const reg = await auth.handler(new Request(`${ISSUER}/oauth2/register`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": "198.51.100.7" },
    body: JSON.stringify({ client_name: "Claude Code", redirect_uris: [LOOPBACK], grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none" }),
  }));
  const { client_id } = await reg.json();
  const verifier = randomBytes(32).toString("base64url");
  const url = new URL(`${ISSUER}/oauth2/authorize`);
  for (const [k, v] of Object.entries({
    response_type: "code", client_id, redirect_uri: LOOPBACK, scope, state: "st",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256", resource: RESOURCE,
  })) url.searchParams.set(k, v);
  const res = await auth.handler(new Request(url, { headers: { cookie } }));
  const to = new URL(res.headers.get("location")!, ORIGIN);
  expect(to.pathname).toBe("/oauth/consent");
  return { cookie, client_id, verifier, oauthQuery: to.search.slice(1) };
}

describe("consent actions", () => {
  it("refuse a signed-out caller and store no consent", async () => {
    const { oauthQuery } = await consentRequest();
    request.cookie = "";
    expect(await allowConsentAction({ oauthQuery, canWrite: true, areas: ["sleep"] })).toEqual({ error: expect.any(String) });
    expect(await testDb.oauthConsent.count()).toBe(0);
  });

  it("Allow grants only what the user chose, keeps offline_access, and returns the client's callback with a code", async () => {
    const { cookie, client_id, verifier, oauthQuery } = await consentRequest();
    request.cookie = cookie;
    const result = await allowConsentAction({ oauthQuery, canWrite: false, areas: ["sleep", "vault"] });
    if (!("url" in result)) throw new Error(result.error);
    const back = new URL(result.url);
    expect(`${back.origin}${back.pathname}`).toBe(LOOPBACK);
    expect(back.searchParams.get("state")).toBe("st");
    const row = await testDb.oauthConsent.findFirstOrThrow({ where: { clientId: client_id } });
    expect(row.scopes).toEqual(["mcp:read", "area:sleep", "area:vault", "offline_access"]);

    const issued = await auth.handler(new Request(`${ISSUER}/oauth2/token`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "authorization_code", code: back.searchParams.get("code")!, redirect_uri: LOOPBACK, client_id, code_verifier: verifier, resource: RESOURCE }),
    }));
    const tokens = await issued.json();
    expect(tokens.scope).toBe("mcp:read area:sleep area:vault offline_access");
    expect(tokens.refresh_token).toEqual(expect.any(String));
  });

  it("Allow with no areas grants no area, and write only if chosen and requested", async () => {
    const { cookie, client_id, oauthQuery } = await consentRequest("mcp:read area:money offline_access");
    request.cookie = cookie;
    const result = await allowConsentAction({ oauthQuery, canWrite: true, areas: [] });
    expect(result).toHaveProperty("url");
    const row = await testDb.oauthConsent.findFirstOrThrow({ where: { clientId: client_id } });
    expect(row.scopes).toEqual(["mcp:read", "offline_access"]);
  });

  it("refuses a tampered request", async () => {
    const { cookie, oauthQuery } = await consentRequest("mcp:read offline_access");
    request.cookie = cookie;
    const tampered = new URLSearchParams(oauthQuery);
    tampered.set("scope", [...MCP_SCOPES, "offline_access"].join(" "));
    expect(await allowConsentAction({ oauthQuery: tampered.toString(), canWrite: true, areas: ["money"] })).toEqual({ error: expect.any(String) });
    expect(await testDb.oauthConsent.count()).toBe(0);
  });

  it("Cancel sends the user back to the client with access_denied and stores nothing", async () => {
    const { cookie, oauthQuery } = await consentRequest();
    request.cookie = cookie;
    const result = await denyConsentAction({ oauthQuery });
    if (!("url" in result)) throw new Error(result.error);
    const back = new URL(result.url);
    expect(`${back.origin}${back.pathname}`).toBe(LOOPBACK);
    expect(back.searchParams.get("error")).toBe("access_denied");
    expect(back.searchParams.get("code")).toBeNull();
    expect(await testDb.oauthConsent.count()).toBe(0);
  });
});

describe("loadConsentRequest", () => {
  it("shows the client's name, its callback host and what it asked for, from the signed request only", async () => {
    const { oauthQuery } = await consentRequest("mcp:read area:sleep area:pages offline_access");
    expect(await loadConsentRequest(oauthQuery)).toEqual({
      ok: true,
      clientName: "Claude Code",
      redirectHost: "127.0.0.1:53682",
      requested: { canWrite: false, areas: ["sleep", "pages"] },
      oauthQuery,
    });
  });

  it("refuses a tampered, unsigned or expired request", async () => {
    const { oauthQuery } = await consentRequest("mcp:read offline_access");
    const tampered = new URLSearchParams(oauthQuery);
    tampered.set("scope", "mcp:read mcp:write offline_access");
    expect(await loadConsentRequest(tampered.toString())).toEqual({ ok: false, reason: "invalid" });
    const unsigned = new URLSearchParams(oauthQuery);
    unsigned.delete("sig");
    expect(await loadConsentRequest(unsigned.toString())).toEqual({ ok: false, reason: "invalid" });
    expect(await loadConsentRequest("")).toEqual({ ok: false, reason: "invalid" });
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 11 * 60_000);
    try {
      expect(await loadConsentRequest(oauthQuery)).toEqual({ ok: false, reason: "invalid" });
    } finally {
      vi.useRealTimers();
    }
  });

  it("refuses a request for a client that is gone or disabled", async () => {
    const { client_id, oauthQuery } = await consentRequest();
    await testDb.oauthClient.update({ where: { clientId: client_id }, data: { disabled: true } });
    expect(await loadConsentRequest(oauthQuery)).toEqual({ ok: false, reason: "unknown-client" });
  });
});
