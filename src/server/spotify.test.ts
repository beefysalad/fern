import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeUser, resetDb, testDb } from "@/test/db";

const state = vi.hoisted(() => ({ user: null as { id: string; email: string } | null, jar: new Map<string, string>(), set: [] as { value: string; options: Record<string, unknown> }[] }));
vi.mock("@/lib/db", () => ({ db: testDb }));
vi.mock("@/server/session", () => ({
  getSessionUser: async () => state.user, requireUser: async () => state.user,
  unauthorized: () => Response.json({ error: "unauthorized" }, { status: 401 }),
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (state.jar.get(name) ? { value: state.jar.get(name) } : undefined),
    set: (name: string, value: string, options: Record<string, unknown>) => { state.set.push({ value, options }); state.jar.set(name, value); },
  }),
}));

import { endSpotify, startSpotify } from "@/app/actions/spotify";
import { GET as callback } from "@/app/api/auth/callback/spotify/route";
import { GET as playing } from "@/app/api/spotify/playing/route";
import { finishConnect, listeningNow } from "./spotify";

type Reply = { status?: number; body?: unknown; headers?: Record<string, string> };
type Seen = { url: URL; auth: string | null; body: Record<string, string> };
/** Stands in for Spotify: how it answers for tokens and for what is playing. */
function fakeSpotify(answers: { token?: () => Reply; playing?: (auth: string) => Reply }) {
  const seen: Seen[] = [];
  vi.stubGlobal("fetch", vi.fn(async (input: string, init: RequestInit = {}) => {
    const url = new URL(input), auth = new Headers(init.headers).get("authorization");
    seen.push({ url, auth, body: Object.fromEntries(new URLSearchParams(String(init.body ?? ""))) });
    const { status = 200, body = null, headers } = (url.pathname === "/api/token" ? answers.token?.() : answers.playing?.(auth!)) ?? { status: 500 };
    return new Response(status === 204 ? null : JSON.stringify(body), { status, headers });
  }));
  return seen;
}
const tokens = (name: string, more = {}): Reply => ({ body: { access_token: `access-${name}`, expires_in: 3600, refresh_token: `refresh-${name}`, ...more } });
const track = (more = {}) => ({ body: { is_playing: true, item: {
  name: "Immortals", artists: [{ name: "Fall Out Boy" }, { name: "Someone" }], external_urls: { spotify: "https://open.spotify.com/track/1" },
  album: { images: [{ url: "https://i.scdn.co/image/640", width: 640 }, { url: "https://i.scdn.co/image/300", width: 300 }, { url: "https://i.scdn.co/image/64", width: 64 }] }, ...more,
} } });
const HOUR = 3_600_000;
let ana: { id: string; email: string }, ben: typeof ana;
const connect = async (who = ana, name = "one", at = Date.now()) => { fakeSpotify({ token: () => tokens(name) }); await finishConnect(who, "code", "verifier", at); };

beforeEach(async () => {
  await resetDb();
  [ana, ben] = [await makeUser(), await makeUser()];
  vi.stubEnv("SPOTIFY_CLIENT_ID", "client");
  vi.stubEnv("SPOTIFY_CLIENT_SECRET", "app-secret");
  vi.stubEnv("SPOTIFY_ALLOWED_EMAILS", ` ${ana.email.toUpperCase()}, ${ben.email}`);
  vi.stubEnv("BETTER_AUTH_URL", "https://fern.test");
  vi.spyOn(console, "error").mockImplementation(() => {});
  state.user = ana;
  state.jar.clear();
  state.set = [];
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });
afterAll(() => testDb.$disconnect());

describe("connecting", () => {
  const start = async () => {
    const reply = await startSpotify();
    if (!reply.ok) throw new Error("not started");
    return new URL(reply.url);
  };
  const back = async (params: Record<string, string>, host = "fern.test") =>
    (await callback(new Request(`https://evil.example/api/auth/callback/spotify?${new URLSearchParams(params)}`, { headers: { host } }))).headers.get("location");
  const stateOf = (url: URL) => url.searchParams.get("state")!;

  it("asks for one permission, and finishes with the code and its verifier", async () => {
    const url = await start();
    expect(url.origin).toBe("https://accounts.spotify.com");
    expect(Object.fromEntries(url.searchParams)).toMatchObject({ scope: "user-read-currently-playing", redirect_uri: "https://fern.test/api/auth/callback/spotify", code_challenge_method: "S256" });
    expect(state.set[0].options).toMatchObject({ httpOnly: true, sameSite: "lax", secure: true, path: "/api/auth/callback/spotify", maxAge: 600 });
    const seen = fakeSpotify({ token: () => tokens("one") });
    expect(await back({ code: "abc", state: stateOf(url) })).toBe("https://fern.test/virtual-home?spotify=connected");
    expect(seen[0].body).toMatchObject({ code: "abc", code_verifier: expect.stringMatching(/^[\w-]{43}$/), redirect_uri: "https://fern.test/api/auth/callback/spotify" });
    const [row] = await testDb.account.findMany();
    expect(row).toMatchObject({ userId: ana.id, providerId: "spotify" });
    expect(JSON.stringify(row)).not.toMatch(/access-one|refresh-one/);
  });
  it("saves nothing for a used, guessed or refused attempt, another person or a signed-out one", async () => {
    const url = await start(), seen = fakeSpotify({ token: () => tokens("one") });
    expect(await back({ code: "abc", state: "guess" })).toContain("spotify=failed");
    expect(await back({ code: "abc", state: stateOf(url) })).toContain("spotify=failed");
    const second = stateOf(await start());
    state.user = ben;
    expect(await back({ code: "abc", state: second })).toContain("spotify=failed");
    state.user = null;
    expect(await back({ code: "abc", state: second })).toBe("https://fern.test/auth?next=%2Fvirtual-home");
    state.user = ana;
    expect(await back({ error: "access_denied", state: stateOf(await start()) })).toContain("spotify=cancelled");
    expect(seen).toEqual([]);
    fakeSpotify({ token: () => ({ status: 400, body: { error: "invalid_grant" } }) });
    expect(await back({ code: "old", state: stateOf(await start()) })).toContain("spotify=failed");
    expect(await testDb.account.count()).toBe(0);
  });
  it("uses 127.0.0.1 for a local Fern, and leads back to localhost where the person is signed in", async () => {
    vi.stubEnv("BETTER_AUTH_URL", "http://localhost:3000");
    expect((await start()).searchParams.get("redirect_uri")).toBe("http://127.0.0.1:3000/api/auth/callback/spotify");
    expect(await back({ code: "a", state: "b" }, "127.0.0.1:3000")).toBe("http://localhost:3000/api/auth/callback/spotify?code=a&state=b");
    expect(await back({ code: "a", state: "b" }, "localhost:3000")).toBe("http://localhost:3000/virtual-home?spotify=failed");
  });
  it("is off for anyone who is not on the list, and without the app's keys", async () => {
    vi.stubEnv("SPOTIFY_ALLOWED_EMAILS", ben.email);
    expect(await startSpotify()).toMatchObject({ ok: false });
    expect(await listeningNow(ana)).toEqual({ state: "off" });
    await expect(finishConnect(ana, "code", "v")).rejects.toThrow("not set up for you");
    vi.stubEnv("SPOTIFY_ALLOWED_EMAILS", "");
    expect(await listeningNow(ben)).toEqual({ state: "off" });
    vi.stubEnv("SPOTIFY_ALLOWED_EMAILS", ben.email);
    vi.stubEnv("SPOTIFY_CLIENT_SECRET", "");
    expect(await listeningNow(ben)).toEqual({ state: "off" });
  });
});

describe("what is playing", () => {
  it("is only ever the signed-in person's own, without tokens", async () => {
    await connect(ana, "ana");
    await connect(ben, "ben");
    const seen = fakeSpotify({ playing: (auth) => track({ name: auth }) });
    const read = async () => { const res = await playing(); return { status: res.status, cache: res.headers.get("cache-control"), text: await res.text() }; };
    expect(JSON.parse((await read()).text).song.title).toBe("Bearer access-ana");
    state.user = ben;
    expect(JSON.parse((await read()).text).song.title).toBe("Bearer access-ben");
    state.user = null;
    expect(await read()).toMatchObject({ status: 401 });
    expect(seen).toHaveLength(2);
    state.user = ana;
    fakeSpotify({ playing: () => track() });
    const answer = await read();
    expect(answer.cache).toBe("no-store");
    expect(answer.text).not.toMatch(/access-|refresh-/);
    expect(JSON.parse(answer.text)).toEqual({ state: "on", song: { title: "Immortals", by: "Fall Out Boy, Someone", cover: "https://i.scdn.co/image/300", url: "https://open.spotify.com/track/1" } });
  });
  it("shows a podcast, and nothing for silence, a pause, an ad or an answer it does not know", async () => {
    await connect();
    const songFor = async (reply: Reply) => { fakeSpotify({ playing: () => reply }); return listeningNow(ana); };
    expect(await songFor({ body: { is_playing: true, item: { name: "Episode 1", show: { name: "A show" }, images: [], external_urls: { spotify: "https://open.spotify.com/episode/1" } } } }))
      .toEqual({ state: "on", song: { title: "Episode 1", by: "A show", cover: null, url: "https://open.spotify.com/episode/1" } });
    const paused = track();
    for (const reply of [{ status: 204 }, { body: { ...paused.body, is_playing: false } }, { body: { is_playing: true, item: null } }, { body: { hello: 1 } }, { body: null }])
      expect(await songFor(reply)).toEqual({ state: "on", song: null });
  });
  it("never passes on an address that is not Spotify's", async () => {
    await connect();
    fakeSpotify({ playing: () => track({ external_urls: { spotify: "javascript:alert(1)" }, album: { images: [{ url: "https://evil.example/x.png", width: 300 }] } }) });
    expect(await listeningNow(ana)).toMatchObject({ song: { cover: null, url: "https://open.spotify.com/" } });
  });
  it("leaves Spotify alone for as long as it asks, and keeps the connection when it is down", async () => {
    await connect();
    fakeSpotify({ playing: () => ({ status: 429, headers: { "retry-after": "40" } }) });
    expect(await listeningNow(ana)).toEqual({ state: "busy", waitMs: 40_000 });
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    expect(await listeningNow(ana)).toEqual({ state: "busy", waitMs: 60_000 });
    fakeSpotify({ playing: () => ({ status: 403 }) });
    expect(await listeningNow(ana)).toEqual({ state: "denied" });
    fakeSpotify({ playing: () => ({ status: 204 }) });
    expect(await listeningNow(ana)).toEqual({ state: "on", song: null });
  });
});

describe("the tokens", () => {
  it("are renewed once, also when two tabs ask together, and the old one stays when Spotify sends no new one", async () => {
    await connect(ana, "one", Date.now() - 2 * HOUR);
    const seen = fakeSpotify({ token: () => tokens("two", { refresh_token: undefined }), playing: () => ({ status: 204 }) });
    await Promise.all([listeningNow(ana), listeningNow(ana)]);
    expect(seen.filter((s) => s.url.pathname === "/api/token").map((s) => s.body)).toEqual([{ grant_type: "refresh_token", refresh_token: "refresh-one" }]);
    expect(seen.filter((s) => s.url.pathname !== "/api/token").map((s) => s.auth)).toEqual(["Bearer access-two", "Bearer access-two"]);
    await testDb.account.updateMany({ data: { accessTokenExpiresAt: new Date(0) } });
    const again = fakeSpotify({ token: () => tokens("three"), playing: () => ({ status: 204 }) });
    await listeningNow(ana);
    expect(again[0].body.refresh_token).toBe("refresh-one");
  });
  it("one that Spotify turns down early is renewed, and only a refused renewal asks to connect again", async () => {
    await connect();
    fakeSpotify({ token: () => tokens("two"), playing: (auth) => (auth === "Bearer access-one" ? { status: 401 } : track()) });
    expect(await listeningNow(ana)).toMatchObject({ state: "on", song: { title: "Immortals" } });
    for (const reply of [{ status: 503 }, { status: 401, body: { error: "invalid_client" } }]) {
      await testDb.account.updateMany({ data: { accessTokenExpiresAt: new Date(0) } });
      fakeSpotify({ token: () => reply });
      expect(await listeningNow(ana)).toMatchObject({ state: "busy" });
    }
    const seen = fakeSpotify({ token: () => ({ status: 400, body: { error: "invalid_grant" } }) });
    expect(await listeningNow(ana)).toEqual({ state: "reconnect" });
    expect(await listeningNow(ana)).toEqual({ state: "reconnect" });
    expect(seen).toHaveLength(1);
    await connect(ana, "new");
    fakeSpotify({ playing: () => ({ status: 204 }) });
    expect(await listeningNow(ana)).toEqual({ state: "on", song: null });
  });
  it("are gone after disconnecting, for that person only", async () => {
    await connect(ana);
    await connect(ben);
    await testDb.account.create({ data: { id: "g", providerId: "google", accountId: "g", userId: ana.id } });
    expect(await endSpotify()).toEqual({ ok: true });
    expect(await listeningNow(ana)).toEqual({ state: "none" });
    expect((await testDb.account.findMany({ orderBy: { providerId: "asc" } })).map((a) => [a.providerId, a.userId])).toEqual([["google", ana.id], ["spotify", ben.id]]);
  });
});
