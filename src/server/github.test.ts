import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeUser, resetDb, testDb } from "@/test/db";
import { fakeGithub, setGithubEnv, TOKEN, tokens } from "@/test/fake-github";
import { beginConnect, disconnectGithub, finishConnect, githubStatus, inTurns, openGithub, readNote } from "./github";

const HOUR = 3_600_000;
const GRANT = "DELETE /applications/client/grant";
let user: string;
const connect = async (name = "one", at = Date.now()) => {
  fakeGithub({ [TOKEN]: tokens(name), "GET /user": { body: { login: "ana" } } });
  await finishConnect(user, "code", "verifier", at);
};
const failure = (work: Promise<unknown>) => work.then(() => "no error", (e: Error & { kind?: string }) => `${e.kind}: ${e.message}`);

beforeEach(async () => { await resetDb(); setGithubEnv(); user = (await makeUser()).id; });
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });
afterAll(() => testDb.$disconnect());

describe("starting to connect", () => {
  it("sends the person to GitHub with a state and a PKCE challenge, and only their own note finishes it", async () => {
    const { url, note } = await beginConnect(user, "import");
    const params = new URL(url).searchParams;
    expect([new URL(url).host, params.get("client_id"), params.get("code_challenge_method")]).toEqual(["github.com", "client", "S256"]);
    expect(params.get("redirect_uri")).toMatch(/\/api\/github\/callback$/);
    expect(note).not.toContain(params.get("state")!);
    const state = params.get("state");
    expect(await readNote(user, note, state)).toMatchObject({ to: "import" });
    expect(await readNote("someone-else", note, state)).toBeNull();
    expect(await readNote(user, note, "another-state")).toBeNull();
    expect(await readNote(user, note, state, Date.now() + 11 * 60_000)).toBeNull();
    expect(await readNote(user, "made-up", state)).toBeNull();
    expect(await readNote(user, undefined, state)).toBeNull();
  });
  it("is off without the app's keys", async () => {
    vi.stubEnv("GITHUB_APP_CLIENT_SECRET", "");
    expect(await githubStatus(user)).toEqual({ state: "off" });
    await expect(beginConnect(user, "settings")).rejects.toThrow("GitHub is not set up");
  });
});

describe("the connection", () => {
  it("keeps the tokens encrypted, for this person only", async () => {
    await connect();
    const row = await testDb.githubConnection.findUniqueOrThrow({ where: { userId: user } });
    expect(JSON.stringify(row)).not.toMatch(/access-one|refresh-one/);
    expect(await githubStatus(user)).toMatchObject({ state: "connected", login: "ana" });
    const other = (await makeUser()).id;
    expect(await githubStatus(other)).toEqual({ state: "none" });
    expect(await failure(openGithub(other))).toMatch(/^reconnect/);
  });
  it("saves nothing when GitHub refuses the code", async () => {
    fakeGithub({ [TOKEN]: { body: { error: "bad_verification_code" } } });
    expect(await failure(finishConnect(user, "old", "v"))).toMatch(/^reconnect/);
    expect(await testDb.githubConnection.count()).toBe(0);
  });
  it("renews an old token once, also when two requests need it together", async () => {
    await connect("one", Date.now() - 9 * HOUR);
    const seen = fakeGithub({ [TOKEN]: tokens("two"), "GET /x": { body: 1 } });
    const both = await Promise.all([openGithub(user), openGithub(user)]);
    await Promise.all(both.map((g) => g.one("/x")));
    expect(seen.filter((s) => s.path.includes("access_token")).map((s) => s.body)).toEqual([expect.objectContaining({ grant_type: "refresh_token", refresh_token: "refresh-one" })]);
    expect(seen.filter((s) => s.path === "/x").map((s) => s.auth)).toEqual(["Bearer access-two", "Bearer access-two"]);
  });
  it("asks to connect again when the renewal is refused, but not when GitHub is down", async () => {
    await connect("one", Date.now() - 9 * HOUR);
    fakeGithub({ [TOKEN]: { status: 503 } });
    expect(await failure(openGithub(user))).toMatch(/^down/);
    expect(await githubStatus(user)).toMatchObject({ state: "connected" });
    fakeGithub({ [TOKEN]: { body: { error: "bad_refresh_token" } } });
    expect(await failure(openGithub(user))).toMatch(/^reconnect/);
    expect(await githubStatus(user)).toMatchObject({ state: "reconnect" });
  });
  it("does not blame the person's connection for a wrong app secret", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await connect("one", Date.now() - 9 * HOUR);
    fakeGithub({ [TOKEN]: { body: { error: "incorrect_client_credentials" } } });
    expect(await failure(openGithub(user))).toMatch(/^down/);
    expect(await githubStatus(user)).toMatchObject({ state: "connected" });
  });
  it("forgets the tokens on disconnect even when GitHub does not answer, and ends them there", async () => {
    await connect();
    const seen = fakeGithub({ [GRANT]: { status: 500 } });
    await disconnectGithub(user);
    expect(seen).toMatchObject([{ body: { access_token: "access-one" }, auth: expect.stringMatching(/^Basic /) }]);
    expect(await githubStatus(user)).toEqual({ state: "none" });
  });
  it("goes with the account", async () => {
    await connect();
    await testDb.user.delete({ where: { id: user } });
    expect(await testDb.githubConnection.count()).toBe(0);
  });
});

describe("taking turns", () => {
  it("starts nothing more once one has failed", async () => {
    let started = 0;
    const work = inTurns(Array.from({ length: 50 }, (_, i) => i), async (i) => {
      started++;
      await new Promise((resolve) => setTimeout(resolve, i ? 5 : 1));
      if (!i) throw new Error("no");
    });
    await expect(work).rejects.toThrow("no");
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(started).toBe(8);
  });
});

describe("reading", () => {
  it("reads every page up to the limit", async () => {
    await connect();
    const page = (n: number) => ({ body: [n], headers: { link: `<https://api.github.com/x?per_page=100&page=4>; rel="last"` } });
    fakeGithub({ "GET /x": page });
    const github = await openGithub(user);
    expect(await github.all("/x", 10)).toEqual({ items: [1, 2, 3, 4], more: false });
    expect(await github.all("/x", 2)).toEqual({ items: [1, 2], more: true });
  });
  it.each([
    [{ status: 404 }, "access: Fern cannot read that"], [{ status: 403 }, "access: "], [{ status: 502 }, "down: "], [{ status: 401 }, "reconnect: "],
    [{ status: 429, headers: { "retry-after": "120" } }, "limit: GitHub is limiting requests. Try again in 2 minutes."],
    [{ status: 403, headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset": String(Math.floor(Date.now() / 1000) + 30) } }, "limit: GitHub is limiting requests. Try again in 1 minute."],
  ])("says what went wrong for %j", async (reply, message) => {
    await connect();
    fakeGithub({ "GET /x": reply });
    expect(await failure((await openGithub(user)).one("/x"))).toContain(message);
    expect(await githubStatus(user)).toMatchObject({ state: reply.status === 401 ? "reconnect" : "connected" });
  });
  it("leaves a newer connection alone when an older token is refused", async () => {
    await connect("one");
    const github = await openGithub(user);
    await connect("two");
    fakeGithub({ "GET /x": { status: 401 } });
    expect(await failure(github.one("/x"))).toMatch(/^reconnect/);
    expect(await githubStatus(user)).toMatchObject({ state: "connected" });
  });
  it("says GitHub is not answering when the network fails", async () => {
    await connect();
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("secret detail")));
    expect(await failure((await openGithub(user)).one("/x"))).toBe("down: GitHub is not answering right now. Try again in a few minutes.");
  });
});
