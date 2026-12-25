import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { google } from "better-auth/social-providers";
import { decryptOAuthToken, setTokenUtil } from "better-auth/oauth2";
import { makeUser, resetDb, testDb } from "@/test/db";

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

  it("knows no Spotify sign-in, and gives no page the Spotify tokens it holds", async () => {
    vi.stubEnv("SPOTIFY_CLIENT_ID", "client");
    vi.stubEnv("SPOTIFY_CLIENT_SECRET", "secret");
    const signedUp = await signUp(), { user } = await signedUp.clone().json(), own = cookieHeaders(signedUp);
    await testDb.account.create({ data: { id: "sp", providerId: "spotify", accountId: user.id, userId: user.id, accessToken: "sealed-a", refreshToken: "sealed-r" } });
    expect((await auth.api.signInSocial({ body: { provider: "spotify" }, headers, asResponse: true })).status).toBe(404);
    expect((await auth.api.linkSocialAccount({ body: { provider: "spotify" }, headers: own, asResponse: true })).status).toBe(404);
    for (const reply of [
      await auth.api.getAccessToken({ body: { accountId: "sp" }, headers: own, asResponse: true }),
      await auth.api.refreshToken({ body: { accountId: "sp" }, headers: own, asResponse: true }),
      await auth.api.listUserAccounts({ headers: own, asResponse: true }),
    ]) expect(await reply.text()).not.toContain("sealed");
    vi.unstubAllEnvs();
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

  /** Signs in with Google as the owner of `body.email`; only Google's external verification is stubbed. */
  async function googleSignIn() {
    const context = await auth.$context;
    const profile = { user: { name: "Real Owner", email: body.email, emailVerified: true }, data: { sub: "google-user-123" } };
    const provider = {
      ...google({ clientId: "test-only-client", clientSecret: "test-only-secret", verifyIdToken: async () => true }),
      getUserInfo: vi.fn(async () => profile),
      getUserInfoFromIdToken: vi.fn(async () => profile),
    };
    // Better Auth's real social sign-in, email matching and link policy execute against Postgres.
    context.socialProviders.unshift(provider);
    try {
      return await auth.api.signInSocial({ body: { provider: "google", idToken: { token: "test-only-id-token" } }, headers, asResponse: true });
    } finally {
      context.socialProviders.shift();
    }
  }

  it("Google sign-in never links to an unverified password account, even with email off", async () => {
    // Otherwise anyone could pre-register another person's address with their own password
    // and keep access once the real owner signs in with Google.
    expect((await signUp()).ok).toBe(true);
    const existing = await testDb.user.findUniqueOrThrow({ where: { email: body.email } });
    expect(existing.emailVerified).toBe(false);
    const sessionsBefore = await testDb.session.count({ where: { userId: existing.id } });

    const response = await googleSignIn();
    expect(response.ok).toBe(false);
    expect(response.headers.getSetCookie().join(";")).not.toContain("session_token=");
    expect(await testDb.user.count()).toBe(1);
    expect(await testDb.account.count({ where: { providerId: "google" } })).toBe(0);
    expect(await testDb.session.count({ where: { userId: existing.id } })).toBe(sessionsBefore);
  });

  it("Google sign-in links to a verified password account with the same email", async () => {
    expect((await signUp()).ok).toBe(true);
    const existing = await testDb.user.update({ where: { email: body.email }, data: { emailVerified: true } });

    const response = await googleSignIn();
    expect(response.status).toBe(200);
    expect(response.headers.getSetCookie().join(";")).toContain("session_token=");

    // Same person, same user row: no duplicate user, and both sign-in methods are attached.
    expect(await testDb.user.count()).toBe(1);
    const accounts = await testDb.account.findMany({ where: { userId: existing.id }, orderBy: { providerId: "asc" } });
    expect(accounts.map((a) => a.providerId)).toEqual(["credential", "google"]);
  });

  it("stores Google's access and refresh tokens encrypted, and still reads ones saved before encryption", async () => {
    // The same helpers Better Auth runs on every token it writes (sign-in, linking, refresh) and reads.
    // The context type is narrower than the helpers' declared one; at runtime it is the same object Better Auth passes.
    const context = (await auth.$context) as unknown as Parameters<typeof setTokenUtil>[1];
    const stored = await setTokenUtil("test-only-refresh-token", context);
    expect(stored).toBeTruthy();
    expect(stored).not.toContain("test-only-refresh-token");
    expect(await decryptOAuthToken(stored!, context)).toBe("test-only-refresh-token");
    // A row from before encryption was turned on keeps working until Google refreshes it.
    expect(await decryptOAuthToken("ya29.plain-legacy-token", context)).toBe("ya29.plain-legacy-token");
  });

  it("the database refuses a second account for the same outside identity", async () => {
    const a = await makeUser({ email: "a1@x.com" }), b = await makeUser({ email: "b1@x.com" });
    await testDb.account.create({ data: { id: "acc-a", accountId: "google-sub-1", providerId: "google", userId: a.id } });
    await expect(testDb.account.create({ data: { id: "acc-b", accountId: "google-sub-1", providerId: "google", userId: b.id } })).rejects.toMatchObject({ code: "P2002" });
    // The same id at another provider is a different identity.
    await testDb.account.create({ data: { id: "acc-c", accountId: "google-sub-1", providerId: "github", userId: b.id } });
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
