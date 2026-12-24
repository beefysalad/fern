import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mcpResource, OAUTH_SCOPES } from "@/server/mcp-oauth";
import { testDb } from "./db";

/**
 * The OAuth provider seeds the /api/mcp resource row once per process, and resetDb empties it; this puts back the same row.
 * Tests that register clients or issue tokens call this after resetDb.
 */
export async function seedMcpResource(): Promise<void> {
  await testDb.oauthResource.upsert({
    where: { identifier: mcpResource() },
    create: { id: randomUUID(), identifier: mcpResource(), name: "Fern MCP", allowedScopes: OAUTH_SCOPES },
    update: {},
  });
}

const LOOPBACK = "http://127.0.0.1:53682/callback";
let address = 0;

export type OAuthGrantFixture = {
  userId: string;
  clientId: string;
  accessToken: string;
  refreshToken: string | undefined;
  /** Grant for a different scope set later, through the same user and client: runs authorize, consent and token again. `requested` is what the client asks for this time. */
  reapprove: (scope: string, requested?: string) => Promise<{ accessToken: string; refreshToken: string | undefined }>;
  /** The provider's refresh_token grant, asking for `scope` if given; the response is returned as is. */
  refresh: (refreshToken: string, scope?: string) => Promise<Response>;
};

/**
 * Runs the real flow against the provider: sign-up, dynamic registration, authorize, consent (with `scope`, what the user
 * approves) and the code exchange. `resource: null` leaves resource= out of both authorize and the token request.
 * Callers must mock @/lib/db with the test database and blank TURNSTILE_SECRET_KEY and RESEND_API_KEY first.
 */
export async function obtainOAuthGrant(opts: {
  scope: string;
  requested?: string;
  resource?: string | null;
  email?: string;
  clientName?: string;
}): Promise<OAuthGrantFixture> {
  const { auth } = await import("@/lib/auth");
  const origin = new URL(process.env.BETTER_AUTH_URL!).origin;
  const issuer = `${origin}/api/auth`;
  const resource = opts.resource === undefined ? mcpResource() : opts.resource;

  const signUp = await auth.api.signUpEmail({
    body: { name: "OAuth User", email: opts.email ?? `${randomUUID()}@fern.test`, password: "correct horse battery" },
    headers: new Headers({ origin }),
    returnHeaders: true,
  });
  const cookie = signUp.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  const userId = signUp.response.user.id;

  const registered = await auth.handler(
    new Request(`${issuer}/oauth2/register`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": `198.18.0.${++address % 250}` },
      body: JSON.stringify({
        client_name: opts.clientName ?? "Claude Code",
        redirect_uris: [LOOPBACK],
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        token_endpoint_auth_method: "none",
      }),
    }),
  );
  if (registered.status !== 201) throw new Error(`registration failed: ${registered.status}`);
  const clientId: string = (await registered.json()).client_id;

  const token = (form: Record<string, string>) =>
    auth.handler(
      new Request(`${issuer}/oauth2/token`, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams(form),
      }),
    );

  async function approve(scope: string, requested = opts.requested ?? OAUTH_SCOPES.join(" ")) {
    const verifier = randomBytes(32).toString("base64url");
    const authorize = new URL(`${issuer}/oauth2/authorize`);
    const params: Record<string, string> = {
      response_type: "code",
      client_id: clientId,
      redirect_uri: LOOPBACK,
      scope: requested,
      state: "s",
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
      code_challenge_method: "S256",
    };
    if (resource !== null) params.resource = resource;
    for (const [k, v] of Object.entries(params)) authorize.searchParams.set(k, v);
    const toConsent = await auth.handler(new Request(authorize, { headers: { cookie } }));
    const consentUrl = new URL(toConsent.headers.get("location") ?? "", origin);
    if (consentUrl.pathname !== "/oauth/consent") throw new Error(`authorize did not reach consent: ${consentUrl.href}`);
    const consent = await auth.handler(
      new Request(`${issuer}/oauth2/consent`, {
        method: "POST",
        headers: { cookie, origin, "content-type": "application/json" },
        body: JSON.stringify({ accept: true, scope, oauth_query: consentUrl.search.slice(1) }),
      }),
    );
    if (consent.status !== 200) throw new Error(`consent failed: ${consent.status}`);
    const code = new URL((await consent.json()).url).searchParams.get("code");
    if (!code) throw new Error("no code");
    const form: Record<string, string> = { grant_type: "authorization_code", code, redirect_uri: LOOPBACK, client_id: clientId, code_verifier: verifier };
    if (resource !== null) form.resource = resource;
    const issued = await token(form);
    if (issued.status !== 200) throw new Error(`token exchange failed: ${issued.status} ${await issued.text()}`);
    const body = await issued.json();
    return { accessToken: body.access_token as string, refreshToken: body.refresh_token as string | undefined };
  }

  const first = await approve(opts.scope);
  return {
    userId,
    clientId,
    ...first,
    reapprove: approve,
    refresh: (refreshToken: string, scope?: string) => {
      const form: Record<string, string> = { grant_type: "refresh_token", refresh_token: refreshToken, client_id: clientId };
      if (resource !== null) form.resource = resource;
      if (scope) form.scope = scope;
      return token(form);
    },
  };
}
