import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { google } from "better-auth/social-providers";
import { resetDb, testDb } from "@/test/db";

vi.mock("@/lib/db", () => ({ db: testDb }));

import { auth } from "./auth";

const body = { email: "a@x.com", name: "Fern User", password: "fern-test-password-42" };
const headers = new Headers({ origin: "http://localhost:3000" });

async function signUp() {
  return auth.api.signUpEmail({ body, headers, asResponse: true });
}

function cookieHeaders(response: Response) {
  const cookie = response.headers.getSetCookie().map((value) => value.split(";")[0]).join("; ");
  expect(cookie).toContain("session_token=");
  return new Headers({ origin: "http://localhost:3000", cookie });
}

describe("Better Auth", () => {
  beforeEach(resetDb);
  afterAll(() => testDb.$disconnect());

  it("email sign-up creates a user and provisions preference and four lists", async () => {
    const response = await signUp();
    expect(response.status).toBe(200);
    const result = await response.json();
    expect(result.user).toMatchObject({ email: body.email, name: body.name });
    expect(await testDb.preference.count({ where: { userId: result.user.id } })).toBe(1);
    expect(await testDb.list.count({ where: { userId: result.user.id } })).toBe(4);
    const credential = await testDb.account.findFirstOrThrow({ where: { userId: result.user.id, providerId: "credential" } });
    expect(credential.password).toBeTruthy();
    expect(credential.password).not.toBe(body.password);
  });

  it("sign-in with the right password returns a session; wrong password fails", async () => {
    expect((await signUp()).ok).toBe(true);
    const response = await auth.api.signInEmail({ body: { email: body.email, password: body.password }, headers, asResponse: true });
    expect(response.ok).toBe(true);
    const session = await auth.api.getSession({ headers: cookieHeaders(response) });
    expect(session?.user.email).toBe(body.email);
    const wrong = await auth.api.signInEmail({ body: { email: body.email, password: "wrong-password" }, headers, asResponse: true });
    expect(wrong.status).toBe(401);
    expect(wrong.headers.get("set-cookie")).toBeNull();
  });

  it("rejects passwords shorter than 8 characters", async () => {
    const response = await auth.api.signUpEmail({ body: { ...body, password: "short" }, headers, asResponse: true });
    expect(response.ok).toBe(false);
    expect(await testDb.user.count()).toBe(0);
    expect(await testDb.account.count()).toBe(0);
  });

  it("a second sign-up with the same email fails", async () => {
    expect((await signUp()).ok).toBe(true);
    expect((await signUp()).ok).toBe(false);
    expect(await testDb.user.count()).toBe(1);
    expect(await testDb.account.count()).toBe(1);
  });

  it("Google sign-in links to an existing unverified password account with the same email", async () => {
    // Owner decision: trust Google and link by email even though the local password account is
    // unverified (there is no email provider yet). Revisit when email verification is added.
    expect((await signUp()).ok).toBe(true);
    const existing = await testDb.user.findUniqueOrThrow({ where: { email: body.email } });
    expect(existing.emailVerified).toBe(false);

    const sessionsBefore = await testDb.session.count({ where: { userId: existing.id } });
    const context = await auth.$context;
    const profile = { user: { name: "Real Owner", email: body.email, emailVerified: true }, data: { sub: "google-user-123" } };
    const provider = {
      ...google({ clientId: "test-only-client", clientSecret: "test-only-secret", verifyIdToken: async () => true }),
      getUserInfo: vi.fn(async () => profile),
      getUserInfoFromIdToken: vi.fn(async () => profile),
    };
    // Stub only Google's external verification/profile boundary. Better Auth's real social
    // sign-in, email matching and link policy execute against Postgres.
    context.socialProviders.unshift(provider);
    try {
      const response = await auth.api.signInSocial({ body: { provider: "google", idToken: { token: "test-only-id-token" } }, headers, asResponse: true });
      expect(response.status).toBe(200);
      expect(response.headers.getSetCookie().join(";")).toContain("session_token=");
      expect(provider.getUserInfoFromIdToken).toHaveBeenCalled();

      // Same person, same user row: no duplicate user, and both sign-in methods are attached.
      expect(await testDb.user.count()).toBe(1);
      const accounts = await testDb.account.findMany({ where: { userId: existing.id }, orderBy: { providerId: "asc" } });
      expect(accounts.map((a) => a.providerId)).toEqual(["credential", "google"]);
      expect(await testDb.session.count({ where: { userId: existing.id } })).toBe(sessionsBefore + 1);

      // The password still works afterwards.
      const again = await auth.api.signInEmail({ body: { email: body.email, password: body.password }, headers, asResponse: true });
      expect(again.ok).toBe(true);
    } finally {
      context.socialProviders.shift();
    }
  });

  it("signOut revokes the session", async () => {
    const response = await signUp();
    expect(response.ok).toBe(true);
    const sessionHeaders = cookieHeaders(response);
    expect(await auth.api.getSession({ headers: sessionHeaders })).not.toBeNull();
    await auth.api.signOut({ headers: sessionHeaders });
    expect(await auth.api.getSession({ headers: sessionHeaders })).toBeNull();
    expect(await testDb.session.count()).toBe(0);
  });
});
