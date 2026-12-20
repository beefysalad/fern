import { createHash, randomBytes } from "node:crypto";
import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

// Keys a local .env may carry must not switch on Turnstile or email for these requests.
vi.hoisted(() => {
  process.env.TURNSTILE_SECRET_KEY = "";
  process.env.RESEND_API_KEY = "";
});
vi.mock("@/lib/db", async () => ({ db: (await import("@/test/db")).testDb }));
// The discovery routes call connection(), which needs a Next request scope that tests do not have.
vi.mock("next/server", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/server")>()), connection: async () => {} }));

import { auth } from "@/lib/auth";
import { MCP_SCOPES } from "@/lib/fern/mcp-scopes";
import { resetDb, testDb } from "@/test/db";
import { GET as resourceMetadataAtPath } from "@/app/.well-known/oauth-protected-resource/api/mcp/route";
import { GET as resourceMetadataAtRoot } from "@/app/.well-known/oauth-protected-resource/route";
import { GET as serverMetadataAtPath } from "@/app/.well-known/oauth-authorization-server/api/auth/route";
import { GET as serverMetadataAtRoot } from "@/app/.well-known/oauth-authorization-server/route";
import { REGISTRATIONS_PER_HOUR, TOTAL_REGISTRATIONS_PER_HOUR } from "@/server/oauth-registration";
import { obtainOAuthGrant, seedMcpResource } from "@/test/oauth";
import { resolveOAuthAccess } from "@/server/oauth-grants";
import { config as proxyConfig } from "@/proxy";

const ORIGIN = new URL(process.env.BETTER_AUTH_URL!).origin;
const ISSUER = `${ORIGIN}/api/auth`;
const RESOURCE = `${ORIGIN}/api/mcp`;
const LOOPBACK = "http://127.0.0.1:53682/callback";

beforeEach(async () => {
  await resetDb();
  // resetDb empties the table the plugin seeds once per process.
  await seedMcpResource();
});
afterAll(() => testDb.$disconnect());

let address = 0;
/** A fresh address per call unless one is given, so the registration limit only bites where a test means it to. */
function register(body: Record<string, unknown>, from = `198.51.100.${++address % 250}`) {
  return auth.handler(
    new Request(`${ORIGIN}/api/auth/oauth2/register`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": from },
      body: JSON.stringify(body),
    }),
  );
}
const claudeCode = (redirect_uris: string[], extra: Record<string, unknown> = {}) => ({
  client_name: "Claude Code",
  redirect_uris,
  grant_types: ["authorization_code", "refresh_token"],
  response_types: ["code"],
  token_endpoint_auth_method: "none",
  ...extra,
});

describe("OAuth discovery", () => {
  it("is not caught by the proxy's sign-in redirect", () => {
    for (const url of [
      "/.well-known/oauth-protected-resource",
      "/.well-known/oauth-protected-resource/api/mcp",
      "/.well-known/oauth-authorization-server",
      "/.well-known/oauth-authorization-server/api/auth",
      "/api/auth/oauth2/register",
    ]) expect(unstable_doesMiddlewareMatch({ config: proxyConfig, url }), url).toBe(false);
  });

  it("serves protected-resource metadata for /api/mcp, at the path-suffixed and root addresses", async () => {
    for (const get of [resourceMetadataAtPath, resourceMetadataAtRoot]) {
      const res = await get();
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.resource).toBe(RESOURCE);
      expect(body.authorization_servers).toEqual([ISSUER]);
      expect(body.bearer_methods_supported).toEqual(["header"]);
      expect(body.scopes_supported).toEqual(expect.arrayContaining([...MCP_SCOPES]));
      expect(body.scopes_supported).not.toContain("openid");
    }
  });

  it("serves authorization-server metadata whose issuer sits on BETTER_AUTH_URL's origin, with S256 and the Fern scopes", async () => {
    const viaAuthHandler = await auth.handler(new Request(`${ORIGIN}/api/auth/.well-known/oauth-authorization-server`));
    for (const res of [
      await serverMetadataAtPath(new Request(`${ORIGIN}/.well-known/oauth-authorization-server/api/auth`)),
      await serverMetadataAtRoot(new Request(`${ORIGIN}/.well-known/oauth-authorization-server`)),
      viaAuthHandler,
    ]) {
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.issuer).toBe(ISSUER);
      expect(new URL(body.issuer).origin).toBe(ORIGIN);
      expect(body.code_challenge_methods_supported).toEqual(["S256"]);
      expect(body.scopes_supported).toEqual(expect.arrayContaining([...MCP_SCOPES]));
      expect(body.scopes_supported).not.toContain("openid");
      expect(body.registration_endpoint).toBe(`${ISSUER}/oauth2/register`);
      expect(body.authorization_endpoint).toBe(`${ISSUER}/oauth2/authorize`);
      expect(body.token_endpoint).toBe(`${ISSUER}/oauth2/token`);
      expect(body.token_endpoint_auth_methods_supported).toContain("none");
      expect(body.grant_types_supported).toEqual(["authorization_code", "refresh_token"]);
      expect(body.jwks_uri).toBeUndefined();
    }
  });
});

describe("OAuth dynamic client registration", () => {
  it("registers a loopback client without a session and links it to the MCP resource", async () => {
    const res = await register(claudeCode([LOOPBACK]));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.client_id).toEqual(expect.any(String));
    expect(body.client_secret).toBeUndefined();
    const client = await testDb.oauthClient.findUniqueOrThrow({ where: { clientId: body.client_id } });
    expect(client.redirectUris).toEqual([LOOPBACK]);
    expect(client.userId).toBeNull();
    expect(await testDb.oauthClientResource.findMany({ where: { clientId: body.client_id }, select: { resourceId: true } })).toEqual([{ resourceId: RESOURCE }]);
  });

  it("accepts localhost and [::1] loopback callbacks and Claude's own https callbacks", async () => {
    for (const uri of [
      "http://localhost:33418/callback",
      "http://[::1]:8080/cb",
      "https://claude.ai/api/mcp/auth_callback",
      "https://claude.com/api/mcp/auth_callback",
    ]) {
      const res = await register(claudeCode([uri]));
      expect(res.status, uri).toBe(201);
    }
  });

  it("refuses any other redirect: other https hosts, non-loopback http, javascript:, data: and custom schemes", async () => {
    for (const uris of [
      ["https://evil.example/cb"],
      ["javascript:alert(1)"],
      ["data:text/html,hi"],
      ["com.example.app:/callback"],
      ["http://evil.example/cb"],
      ["http://127.0.0.1.evil.example/cb"],
      ["https://claude.ai/somewhere-else"],
      ["https://claude.ai.evil.example/api/mcp/auth_callback"],
      ["http://localhost/cb#frag"],
      [LOOPBACK, "https://evil.example/cb"],
      [],
    ]) {
      const res = await register(claudeCode(uris));
      expect(res.status, uris.join(" ")).toBe(400);
      expect((await res.json()).error, uris.join(" ")).toBe("invalid_redirect_uri");
    }
    expect(await testDb.oauthClient.count()).toBe(0);
  });

  it("refuses scopes that are not Fern's and grants other than code and refresh", async () => {
    const openid = await register(claudeCode([LOOPBACK], { scope: "mcp:read openid" }));
    expect(openid.status).toBe(400);
    const m2m = await register(claudeCode([LOOPBACK], { grant_types: ["client_credentials"], response_types: [] }));
    expect(m2m.status).toBe(400);
    expect(await testDb.oauthClient.count()).toBe(0);
  });

  it(`refuses the ${REGISTRATIONS_PER_HOUR + 1}st registration within an hour from one address`, async () => {
    const from = "203.0.113.7";
    for (let i = 0; i < REGISTRATIONS_PER_HOUR; i++) expect((await register(claudeCode([LOOPBACK]), from)).status).toBe(201);
    const refused = await register(claudeCode([LOOPBACK]), from);
    expect(refused.status).toBe(429);
    expect(refused.headers.get("retry-after")).toBe("3600");
    expect(await testDb.oauthClient.count()).toBe(REGISTRATIONS_PER_HOUR);
    // Another address is unaffected.
    expect((await register(claudeCode([LOOPBACK]), "203.0.113.8")).status).toBe(201);
  });

  it(`refuses every address once ${TOTAL_REGISTRATIONS_PER_HOUR} registrations were made within an hour, inserting nothing`, async () => {
    // Many distinct addresses, each well under its own allowance; older rows fall outside the window and do not count.
    const now = Date.now();
    await testDb.mcpClientRegistration.createMany({
      data: [
        ...Array.from({ length: TOTAL_REGISTRATIONS_PER_HOUR }, (_, i) => ({ ipHash: `seeded-${i}`, at: new Date(now - 30 * 60_000) })),
        { ipHash: "seeded-old", at: new Date(now - 61 * 60_000) },
      ],
    });
    const refused = await register(claudeCode([LOOPBACK]), "192.0.2.200");
    expect(refused.status).toBe(429);
    expect(refused.headers.get("retry-after")).toBe("3600");
    expect(await testDb.oauthClient.count()).toBe(0);
    expect(await testDb.mcpClientRegistration.count({ where: { ipHash: { not: { startsWith: "seeded-" } } } })).toBe(0);

    // One slot below the cap, the next registration gets in.
    await testDb.mcpClientRegistration.deleteMany({ where: { ipHash: "seeded-0" } });
    expect((await register(claudeCode([LOOPBACK]), "192.0.2.201")).status).toBe(201);
    expect((await register(claudeCode([LOOPBACK]), "192.0.2.202")).status).toBe(429);
  });
});

describe("OAuth registration refused for its redirect address", () => {
  it("uses up no registration slot", async () => {
    const from = "203.0.113.50";
    for (let i = 0; i < REGISTRATIONS_PER_HOUR + 2; i++) expect((await register(claudeCode(["https://evil.example/cb"]), from)).status).toBe(400);
    expect(await testDb.mcpClientRegistration.count()).toBe(0);
    expect(await testDb.oauthClient.count()).toBe(0);
    // The full allowance is still there for good registrations from the same address.
    for (let i = 0; i < REGISTRATIONS_PER_HOUR; i++) expect((await register(claudeCode([LOOPBACK]), from)).status).toBe(201);
    expect((await register(claudeCode([LOOPBACK]), from)).status).toBe(429);
  });
});

describe("OAuth authorization code flow", () => {
  it("registers Codex with a loopback callback and retains the narrowed MCP grant after refresh", async () => {
    const scope = "mcp:read mcp:write area:pages offline_access";
    const grant = await obtainOAuthGrant({ clientName: "Codex", resource: RESOURCE, scope });
    const client = await testDb.oauthClient.findUniqueOrThrow({ where: { clientId: grant.clientId } });
    expect(client.name).toBe("Codex");
    expect(client.redirectUris).toEqual([LOOPBACK]);
    expect(await resolveOAuthAccess(grant.accessToken)).toMatchObject({
      userId: grant.userId, canWrite: true, areas: ["pages"],
    });
    const consent = await testDb.oauthConsent.findFirstOrThrow({ where: { clientId: grant.clientId } });
    expect(consent.scopes).toEqual(scope.split(" "));
    expect(grant.refreshToken).toEqual(expect.any(String));

    const refreshed = await grant.refresh(grant.refreshToken!);
    expect(refreshed.status).toBe(200);
    const tokens = await refreshed.json();
    expect(tokens.scope).toBe(scope);
    expect(tokens.refresh_token).not.toBe(grant.refreshToken);
    expect(await resolveOAuthAccess(tokens.access_token)).toMatchObject({
      userId: grant.userId, canWrite: true, areas: ["pages"],
    });
  });

  it("issues an opaque, resource-bound access token and a refresh token only after consent, with PKCE", async () => {
    const signUp = await auth.api.signUpEmail({
      body: { name: "OAuth User", email: "oauth@fern.test", password: "correct horse battery" },
      headers: new Headers({ origin: ORIGIN }),
      returnHeaders: true,
    });
    const cookie = signUp.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
    const { client_id } = await (await register(claudeCode([LOOPBACK]))).json();

    const verifier = randomBytes(32).toString("base64url");
    const challenge = createHash("sha256").update(verifier).digest("base64url");
    const authorize = new URL(`${ISSUER}/oauth2/authorize`);
    for (const [k, v] of Object.entries({
      response_type: "code", client_id, redirect_uri: LOOPBACK, scope: [...MCP_SCOPES, "offline_access"].join(" "),
      state: "s1", code_challenge: challenge, code_challenge_method: "S256", resource: RESOURCE,
    })) authorize.searchParams.set(k, v);

    // Without PKCE the request never reaches consent.
    const noPkce = new URL(authorize);
    noPkce.searchParams.delete("code_challenge");
    noPkce.searchParams.delete("code_challenge_method");
    const refusedNoPkce = await auth.handler(new Request(noPkce, { headers: { cookie } }));
    const noPkceTo = refusedNoPkce.headers.get("location") ?? "";
    expect(noPkceTo).not.toContain("/oauth/consent");
    expect(noPkceTo).toContain("error=");

    // A signed-in user is sent to Fern's consent page, never straight back with a code.
    const toConsent = await auth.handler(new Request(authorize, { headers: { cookie } }));
    expect(toConsent.status, toConsent.headers.get("location") ?? "").toBe(302);
    const consentUrl = new URL(toConsent.headers.get("location")!, ORIGIN);
    expect(consentUrl.pathname, consentUrl.href).toBe("/oauth/consent");
    const oauthQuery = consentUrl.search.slice(1);

    const consent = await auth.handler(
      new Request(`${ISSUER}/oauth2/consent`, {
        method: "POST",
        headers: { cookie, origin: ORIGIN, "content-type": "application/json" },
        body: JSON.stringify({ accept: true, scope: "mcp:read area:sleep offline_access", oauth_query: oauthQuery }),
      }),
    );
    expect(consent.status).toBe(200);
    const back = new URL((await consent.json()).url);
    expect(`${back.origin}${back.pathname}`).toBe(LOOPBACK);
    const code = back.searchParams.get("code")!;
    expect(back.searchParams.get("state")).toBe("s1");

    const consentRow = await testDb.oauthConsent.findFirstOrThrow({ where: { clientId: client_id } });
    expect(consentRow.scopes).toEqual(["mcp:read", "area:sleep", "offline_access"]);

    const token = (form: Record<string, string>) =>
      auth.handler(new Request(`${ISSUER}/oauth2/token`, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams(form),
      }));
    const exchange = { grant_type: "authorization_code", code, redirect_uri: LOOPBACK, client_id, code_verifier: verifier, resource: RESOURCE };
    expect((await token({ ...exchange, code_verifier: randomBytes(32).toString("base64url") })).status).toBe(400);
    const issued = await token(exchange);
    expect(issued.status).toBe(200);
    const tokens = await issued.json();
    expect(tokens.scope).toBe("mcp:read area:sleep offline_access");
    expect(tokens.expires_in).toBe(3600);
    expect(tokens.access_token.split(".")).toHaveLength(1); // opaque, not a JWT
    expect(tokens.refresh_token).toEqual(expect.any(String));
    const stored = await testDb.oauthAccessToken.findFirstOrThrow({ where: { clientId: client_id } });
    expect(stored.token).not.toBe(tokens.access_token); // only a hash is stored
    expect(stored.resources).toEqual([RESOURCE]);
    const refresh = await testDb.oauthRefreshToken.findFirstOrThrow({ where: { clientId: client_id } });
    expect(refresh.expiresAt.getTime() - refresh.createdAt.getTime()).toBe(30 * 86_400_000);

    // Refreshing rotates the refresh token and keeps the approved scope.
    const refreshed = await token({ grant_type: "refresh_token", refresh_token: tokens.refresh_token, client_id, resource: RESOURCE });
    expect(refreshed.status).toBe(200);
    const next = await refreshed.json();
    expect(next.scope).toBe("mcp:read area:sleep offline_access");
    expect(next.refresh_token).not.toBe(tokens.refresh_token);
    expect((await token({ grant_type: "refresh_token", refresh_token: tokens.refresh_token, client_id, resource: RESOURCE })).status).toBe(400);

    // The code is single use; after the replay, the token family no longer refreshes.
    expect((await token(exchange)).status).toBe(400);
    const afterReplay = await token({ grant_type: "refresh_token", refresh_token: next.refresh_token, client_id, resource: RESOURCE });
    expect(afterReplay.status).toBe(400);
  });
});

describe("OAuth consent is always asked", () => {
  async function setUp() {
    const signUp = await auth.api.signUpEmail({
      body: { name: "OAuth User", email: "again@fern.test", password: "correct horse battery" },
      headers: new Headers({ origin: ORIGIN }),
      returnHeaders: true,
    });
    const cookie = signUp.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
    const { client_id } = await (await register(claudeCode([LOOPBACK]))).json();
    const verifier = randomBytes(32).toString("base64url");
    const challenge = createHash("sha256").update(verifier).digest("base64url");
    const authorizeUrl = (extra: Record<string, string> = {}) => {
      const url = new URL(`${ISSUER}/oauth2/authorize`);
      for (const [k, v] of Object.entries({
        response_type: "code", client_id, redirect_uri: LOOPBACK, scope: [...MCP_SCOPES, "offline_access"].join(" "),
        state: "s1", code_challenge: challenge, code_challenge_method: "S256", resource: RESOURCE, ...extra,
      })) url.searchParams.set(k, v);
      return url;
    };
    const token = (form: Record<string, string>) =>
      auth.handler(new Request(`${ISSUER}/oauth2/token`, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams(form),
      }));
    const approve = async (oauthQuery: string, scope: string) => {
      const res = await auth.handler(new Request(`${ISSUER}/oauth2/consent`, {
        method: "POST",
        headers: { cookie, origin: ORIGIN, "content-type": "application/json" },
        body: JSON.stringify({ accept: true, scope, oauth_query: oauthQuery }),
      }));
      expect(res.status).toBe(200);
      return new URL((await res.json()).url);
    };
    return { cookie, client_id, verifier, authorizeUrl, token, approve };
  }
  const consentQuery = (res: Response) => {
    expect(res.status, res.headers.get("location") ?? "").toBe(302);
    const to = new URL(res.headers.get("location")!, ORIGIN);
    expect(to.pathname, to.href).toBe("/oauth/consent");
    expect(to.searchParams.get("code")).toBeNull();
    return to.search.slice(1);
  };

  it("sends an already-approved client back to the consent page instead of issuing a code", async () => {
    const { cookie, client_id, authorizeUrl, approve } = await setUp();
    const first = consentQuery(await auth.handler(new Request(authorizeUrl(), { headers: { cookie } })));
    const back = await approve(first, [...MCP_SCOPES, "offline_access"].join(" "));
    expect(back.searchParams.get("code")).toEqual(expect.any(String));
    // The stored consent now covers everything the client asks for, yet a second request still asks the user.
    const consentRow = await testDb.oauthConsent.findFirstOrThrow({ where: { clientId: client_id } });
    expect(consentRow.scopes).toEqual(expect.arrayContaining([...MCP_SCOPES]));
    consentQuery(await auth.handler(new Request(authorizeUrl(), { headers: { cookie } })));
    // The same for a narrower request, and when the request arrives as a POST form.
    consentQuery(await auth.handler(new Request(authorizeUrl({ scope: "mcp:read offline_access", state: "s2" }), { headers: { cookie } })));
    const form = await auth.handler(new Request(`${ISSUER}/oauth2/authorize`, {
      method: "POST",
      headers: { cookie, origin: ORIGIN, "content-type": "application/x-www-form-urlencoded" },
      body: authorizeUrl().searchParams,
    }));
    if (form.status === 302) consentQuery(form);
    else {
      const body = await form.json();
      expect(new URL(body.url, ORIGIN).pathname).toBe("/oauth/consent");
    }
  });

  it("refuses prompt=none rather than issuing a code silently", async () => {
    const { cookie, authorizeUrl, approve } = await setUp();
    await approve(consentQuery(await auth.handler(new Request(authorizeUrl(), { headers: { cookie } }))), [...MCP_SCOPES, "offline_access"].join(" "));
    const silent = await auth.handler(new Request(authorizeUrl({ prompt: "none" }), { headers: { cookie } }));
    const to = silent.headers.get("location") ?? "";
    expect(to).not.toContain("code=");
    expect(silent.status === 302 ? new URL(to).searchParams.get("error") : (await silent.json()).error).toBe("consent_required");
  });

  it("asks a signed-in user for consent even when the client wants a fresh login or a max_age", async () => {
    const { cookie, authorizeUrl } = await setUp();
    const q = new URLSearchParams(consentQuery(await auth.handler(new Request(authorizeUrl({ prompt: "login", max_age: "0" }), { headers: { cookie } }))));
    expect(q.get("prompt")).toBe("consent");
    expect(q.get("max_age")).toBeNull();
  });

  it("sends a signed-out visitor to the consent page, which the proxy turns into sign-in and back", async () => {
    const { authorizeUrl } = await setUp();
    const res = await auth.handler(new Request(authorizeUrl()));
    const query = consentQuery(res);
    expect(new URLSearchParams(query).get("sig")).toEqual(expect.any(String));
  });

  it("a refresh asking for wider scope never gets it", async () => {
    const { cookie, client_id, verifier, authorizeUrl, token, approve } = await setUp();
    const back = await approve(consentQuery(await auth.handler(new Request(authorizeUrl(), { headers: { cookie } }))), "mcp:read area:sleep offline_access");
    const tokens = await (await token({ grant_type: "authorization_code", code: back.searchParams.get("code")!, redirect_uri: LOOPBACK, client_id, code_verifier: verifier, resource: RESOURCE })).json();
    expect(tokens.scope).toBe("mcp:read area:sleep offline_access");
    const wider = await token({ grant_type: "refresh_token", refresh_token: tokens.refresh_token, client_id, resource: RESOURCE, scope: "mcp:read mcp:write area:sleep area:money offline_access" });
    if (wider.status === 200) {
      const scope: string = (await wider.json()).scope;
      expect(scope.split(" ")).not.toContain("mcp:write");
      expect(scope.split(" ")).not.toContain("area:money");
    } else expect(wider.status).toBe(400);
    const access = await testDb.oauthAccessToken.findMany({ where: { clientId: client_id } });
    for (const row of access) expect(row.scopes).not.toContain("mcp:write");
  });
});
