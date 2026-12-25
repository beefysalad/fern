import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeUser, resetDb, testDb } from "@/test/db";
import { fakeGithub, setGithubEnv, TOKEN, tokens } from "@/test/fake-github";

const state = vi.hoisted(() => ({ user: "", jar: new Map<string, string>(), set: [] as { name: string; value: string; options: Record<string, unknown> }[] }));
vi.mock("@/server/session", () => ({
  getSessionUser: async () => (state.user ? { id: state.user } : null),
  requireUser: async () => ({ id: state.user }),
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (state.jar.get(name) ? { value: state.jar.get(name) } : undefined),
    set: (name: string, value: string, options: Record<string, unknown>) => { state.set.push({ name, value, options }); state.jar.set(name, value); },
  }),
}));
vi.mock("next/server", () => ({ connection: async () => {} }));

import { startGithub } from "@/app/actions/github";
import { GET as callback } from "./callback/route";
import { GET as installed } from "./installed/route";

const back = async (params: Record<string, string>) =>
  (await callback(new Request(`https://evil.example/api/github/callback?${new URLSearchParams(params)}`))).headers.get("location");
/** Presses Connect, and gives the state GitHub would send back. */
const start = async (to: "settings" | "import" = "import") => {
  const reply = await startGithub(to);
  if (!reply.ok) throw new Error("not started");
  return new URL(reply.url).searchParams.get("state")!;
};
const github = (installations: unknown[] = [{ id: 1 }]) =>
  fakeGithub({ [TOKEN]: tokens("one"), "GET /user": { body: { login: "ana" } }, "GET /user/installations": { body: { installations } } });

beforeEach(async () => {
  await resetDb();
  setGithubEnv();
  vi.stubEnv("BETTER_AUTH_URL", "https://fern.test");
  vi.spyOn(console, "error").mockImplementation(() => {});
  state.user = (await makeUser()).id;
  state.jar.clear();
  state.set = [];
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });
afterAll(() => testDb.$disconnect());

describe("coming back from GitHub", () => {
  it("connects, sends the code with its verifier, and goes back to where it started", async () => {
    const sent = await start();
    expect(state.set[0].options).toMatchObject({ httpOnly: true, sameSite: "lax", secure: true, path: "/api/github", maxAge: 600 });
    const seen = github();
    expect(await back({ code: "abc", state: sent })).toBe("https://fern.test/projects/import?github=connected");
    expect(seen[0].body).toMatchObject({ code: "abc", code_verifier: expect.stringMatching(/^[\w-]{43}$/), redirect_uri: "https://fern.test/api/github/callback" });
    expect(await testDb.githubConnection.findUnique({ where: { userId: state.user } })).toMatchObject({ login: "ana" });
  });
  it("works once", async () => {
    const sent = await start("settings");
    github();
    expect(await back({ code: "abc", state: sent })).toBe("https://fern.test/settings?tab=connections&github=connected");
    const seen = github();
    expect(await back({ code: "abc", state: sent })).toBe("https://fern.test/settings?tab=connections&github=failed");
    expect(seen).toEqual([]);
  });
  it("goes on to choosing repositories when there are none", async () => {
    const sent = await start();
    github([]);
    expect(await back({ code: "abc", state: sent })).toBe("https://github.com/apps/fern-test/installations/new");
  });
  it("saves nothing for another state, another person or a signed-out one", async () => {
    const seen = github();
    const sent = await start();
    expect(await back({ code: "abc", state: "guess" })).toContain("github=failed");
    await start();
    state.user = (await makeUser()).id;
    expect(await back({ code: "abc", state: sent })).toContain("github=failed");
    state.user = "";
    expect(await back({ code: "abc", state: sent })).toBe("https://fern.test/auth?next=%2Fsettings%3Ftab%3Dconnections");
    expect([seen, await testDb.githubConnection.count()]).toEqual([[], 0]);
  });
  it("tells a no from a failure", async () => {
    expect(await back({ error: "access_denied", state: await start() })).toContain("/projects/import?github=cancelled");
    const sent = await start();
    fakeGithub({ [TOKEN]: { body: { error: "bad_verification_code" } } });
    expect(await back({ code: "abc", state: sent })).toContain("/projects/import?github=failed");
  });
  it("opens the import page after repositories were chosen", async () => {
    expect((await installed()).headers.get("location")).toBe("https://fern.test/projects/import");
  });
});
