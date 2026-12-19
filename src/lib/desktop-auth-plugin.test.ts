import { randomBytes } from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetDb, testDb } from "@/test/db";

vi.mock("@/lib/db", () => ({ db: testDb }));

import { auth } from "./auth";
import { issueDesktopCode, s256 } from "@/server/desktop-auth";

const browserHeaders = new Headers({ origin: "http://localhost:3000" });
const credentials = { email: "desk@x.com", name: "Desk User", password: "fern-test-password-42" };

/** The exact kind of request the desktop shell sends: a cookie-free JSON POST with no Origin header. */
function exchange(body: unknown) {
  return auth.handler(
    new Request("http://localhost:3000/api/auth/desktop/exchange", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
}

async function signedInBrowser() {
  const response = await auth.api.signUpEmail({ body: credentials, headers: browserHeaders, asResponse: true });
  expect(response.ok).toBe(true);
  const user = (await response.json()).user as { id: string };
  const cookie = response.headers.getSetCookie().map((v) => v.split(";")[0]).join("; ");
  expect(cookie).toContain("session_token=");
  return { userId: user.id, headers: new Headers({ origin: "http://localhost:3000", cookie }) };
}

/** Issues a code the way /desktop/confirm would, and returns what the app would hold. */
async function flowFor(userId: string) {
  const verifier = randomBytes(32).toString("base64url");
  const state = randomBytes(16).toString("base64url");
  const code = await issueDesktopCode({ userId, challenge: s256(verifier), state });
  return { code, state, verifier };
}

function sessionCookie(response: Response) {
  const cookie = response.headers.getSetCookie().map((v) => v.split(";")[0]).join("; ");
  return new Headers({ origin: "http://localhost:3000", cookie });
}

describe("desktop exchange endpoint", () => {
  beforeEach(resetDb);
  afterEach(() => vi.restoreAllMocks());
  afterAll(() => testDb.$disconnect());

  it("answers a valid code with 200, the ok body, no-store and a session cookie", async () => {
    const { userId } = await signedInBrowser();
    const response = await exchange(await flowFor(userId));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect(response.headers.get("cache-control")).toContain("no-store");
    // The desktop shell accepts exactly one host-only, HttpOnly session cookie with a Max-Age; pin that contract here.
    const setCookies = response.headers.getSetCookie();
    expect(setCookies).toHaveLength(1);
    expect(setCookies[0]).toMatch(/^(__Secure-)?better-auth\.session_token=/);
    expect(setCookies[0]).toMatch(/;\s*HttpOnly/i);
    expect(setCookies[0]).toMatch(/;\s*Max-Age=\d+/i);
    expect(setCookies[0]).toMatch(/;\s*Path=\//i);
    expect(setCookies[0]).not.toMatch(/;\s*Domain=/i);
    const desktop = sessionCookie(response);
    expect(desktop.get("cookie")).toContain("session_token=");
    expect((await auth.api.getSession({ headers: desktop }))?.user.id).toBe(userId);
  });

  it("issues a new session, not the browser's", async () => {
    const { userId, headers } = await signedInBrowser();
    const response = await exchange(await flowFor(userId));
    expect(response.status).toBe(200);
    const sessions = await testDb.session.findMany({ where: { userId } });
    expect(sessions).toHaveLength(2);
    expect(new Set(sessions.map((s) => s.token)).size).toBe(2);
    expect(headers.get("cookie")).not.toBe(sessionCookie(response).get("cookie"));
  });

  it("keeps the two sessions independent when either one signs out", async () => {
    const first = await signedInBrowser();
    const desktop = sessionCookie(await exchange(await flowFor(first.userId)));
    await auth.api.signOut({ headers: first.headers });
    expect(await auth.api.getSession({ headers: first.headers })).toBeNull();
    expect((await auth.api.getSession({ headers: desktop }))?.user.id).toBe(first.userId);

    const again = await auth.api.signInEmail({
      body: { email: credentials.email, password: credentials.password },
      headers: browserHeaders,
      asResponse: true,
    });
    const browser = sessionCookie(again);
    await auth.api.signOut({ headers: desktop });
    expect(await auth.api.getSession({ headers: desktop })).toBeNull();
    expect((await auth.api.getSession({ headers: browser }))?.user.id).toBe(first.userId);
  });

  it("answers every failure with the same generic 400", async () => {
    const { userId } = await signedInBrowser();
    const good = await flowFor(userId);
    const expired = await flowFor(userId);
    await testDb.desktopAuthCode.updateMany({
      where: { codeHash: s256(expired.code) },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    const reused = await flowFor(userId);
    expect((await exchange(reused)).status).toBe(200);

    const attempts: unknown[] = [
      { ...good, verifier: randomBytes(32).toString("base64url") },
      { ...good, state: "some-other-state-value" },
      expired,
      reused,
      {},
      { code: good.code },
      { code: 1, state: 2, verifier: 3 },
      "not an object",
    ];
    const bodies = new Set<string>();
    for (const attempt of attempts) {
      const response = await exchange(attempt);
      expect(response.status).toBe(400);
      expect(response.headers.get("cache-control")).toContain("no-store");
      expect(response.headers.getSetCookie()).toEqual([]);
      bodies.add(await response.text());
    }
    expect([...bodies]).toEqual([JSON.stringify({ error: "invalid" })]);
    // The rejected tries did not burn the good code.
    expect((await exchange(good)).status).toBe(200);
  });

  it("lets exactly one of two simultaneous exchanges of one code win", async () => {
    const { userId } = await signedInBrowser();
    const flow = await flowFor(userId);
    const statuses = (await Promise.all([exchange(flow), exchange(flow)])).map((r) => r.status).sort();
    expect(statuses).toEqual([200, 400]);
  });

  it("does not mount the generic one-time-token endpoints", async () => {
    const verify = await auth.handler(
      new Request("http://localhost:3000/api/auth/one-time-token/verify", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token: "anything" }),
      }),
    );
    expect(verify.status).toBe(404);
    const generate = await auth.handler(new Request("http://localhost:3000/api/auth/one-time-token/generate"));
    expect(generate.status).toBe(404);
  });

  it("never logs the code, state or verifier", async () => {
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
    const { userId } = await signedInBrowser();
    const flow = await flowFor(userId);
    await exchange(flow);
    await exchange({ ...flow, verifier: "wrong-verifier-wrong-verifier-wrong-verifier" });
    const logged = JSON.stringify(spies.flatMap((s) => s.mock.calls));
    for (const secret of [flow.code, flow.state, flow.verifier]) expect(logged).not.toContain(secret);
  });
});
