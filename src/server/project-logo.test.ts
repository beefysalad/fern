import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { exactProject, makeUser, resetDb, testDb } from "@/test/db";
import { clearR2Env, fakeR2 } from "@/test/fake-r2";

const state = vi.hoisted(() => ({ user: "" }));
vi.mock("@/lib/db", async () => ({ db: (await import("@/test/db")).testDb }));
vi.mock("@/server/session", () => ({
  getSessionUser: async () => (state.user ? { id: state.user } : null),
  requireUser: async () => ({ id: state.user }),
  unauthorized: () => Response.json({ error: "unauthorized" }, { status: 401 }),
}));
import { removeProjectLogo, saveProjectLogo } from "@/app/actions/projects";
import { GET } from "@/app/api/projects/[id]/logo/[file]/route";
import { clearLogo, setLogo } from "./project-logo";
import { createProject, deleteProject, listProjects, ProjectNotFoundError } from "./projects";

const png = (text = "one") => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...new TextEncoder().encode(text)]);
const jpg = () => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2]);
const fern = { key: "FERN", name: "Fern", color: "#7a2fc2" };
const saved = async () => (await testDb.project.findFirstOrThrow()).logo;
let r2: ReturnType<typeof fakeR2>;
let userId: string;

beforeEach(async () => {
  await resetDb();
  r2 = fakeR2();
  vi.spyOn(console, "error").mockImplementation(() => {});
  userId = state.user = (await makeUser()).id;
  await createProject(userId, fern);
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

describe("a project's logo", () => {
  it("is saved in the account's folder under a new name", async () => {
    const view = await setLogo(userId, await exactProject(), png());
    expect(view.logo).toMatch(/^[0-9a-f-]{36}\.png$/);
    expect([...r2.files.keys()]).toEqual([`users/${userId}/logos/${view.logo}`]);
    expect(r2.files.get(`users/${userId}/logos/${view.logo}`)?.type).toBe("image/png");
    expect((await listProjects(userId))[0].logo).toBe(view.logo);
  });

  it("deletes the old file when replaced, removed, or its project is deleted", async () => {
    await setLogo(userId, await exactProject(), png());
    const second = await setLogo(userId, await exactProject(), jpg());
    expect([...r2.files.keys()]).toEqual([`users/${userId}/logos/${second.logo}`]);
    expect(second.logo).toMatch(/\.jpg$/);
    expect((await clearLogo(userId, await exactProject())).logo).toBeNull();
    expect(r2.files.size).toBe(0);
    await setLogo(userId, await exactProject(), png());
    await deleteProject(userId, await exactProject(), "FERN");
    expect(r2.files.size).toBe(0);
  });

  it("keeps the old logo when the upload fails", async () => {
    const { logo } = await setLogo(userId, await exactProject(), png());
    r2.fail = { method: "PUT", status: 500 };
    await expect(setLogo(userId, await exactProject(), png("two"))).rejects.toThrow("Fern could not reach its image storage");
    expect(await saved()).toBe(logo);
    expect(r2.files.size).toBe(1);
  });

  it("cleans up after an upload that may have arrived although it failed", async () => {
    r2.fail = { method: "PUT", status: "offline" };
    await expect(setLogo(userId, await exactProject(), png())).rejects.toThrow("Fern could not reach its image storage");
    expect(r2.calls.map((call) => call.split(" ")[0])).toEqual(["PUT", "DELETE"]);
    expect(r2.calls[1].slice(7)).toBe(r2.calls[0].slice(4));
  });

  it("keeps the new file when the change was saved but its answer was lost", async () => {
    const project = await exactProject();
    const real = testDb.$transaction.bind(testDb) as (work: unknown) => Promise<unknown>;
    vi.spyOn(testDb, "$transaction").mockImplementationOnce((async (work: unknown) => { await real(work); throw new Error("connection lost"); }) as never);
    await expect(setLogo(userId, project, png())).rejects.toThrow("connection lost");
    expect([...r2.files.keys()]).toEqual([`users/${userId}/logos/${await saved()}`]);
  });

  it("still succeeds when an old file cannot be deleted", async () => {
    await setLogo(userId, await exactProject(), png());
    r2.fail = { method: "DELETE", status: 500 };
    const { logo } = await setLogo(userId, await exactProject(), png("two"));
    expect(await saved()).toBe(logo);
    expect((await clearLogo(userId, await exactProject())).logo).toBeNull();
    await expect(deleteProject(userId, await exactProject(), "FERN")).resolves.toBeUndefined();
  });

  it("ends with one file, the one the project names, after two saves at once", async () => {
    const project = await exactProject();
    await Promise.all([setLogo(userId, project, png("a")), setLogo(userId, project, png("b"))]);
    expect([...r2.files.keys()]).toEqual([`users/${userId}/logos/${await saved()}`]);
  });

  it("cannot be set or cleared by another account, and leaves no file behind", async () => {
    const other = (await makeUser()).id;
    await expect(setLogo(other, await exactProject(), png())).rejects.toThrow(ProjectNotFoundError);
    await expect(clearLogo(other, await exactProject())).rejects.toThrow(ProjectNotFoundError);
    expect(r2.files.size).toBe(0);
    expect(await saved()).toBeNull();
  });

  it("is left out while storage is not set up", async () => {
    await setLogo(userId, await exactProject(), png());
    clearR2Env();
    expect((await listProjects(userId))[0].logo).toBeNull();
  });
});

describe("the actions", () => {
  const send = async (body: Blob | string) => {
    const form = new FormData();
    form.set("logo", body);
    return saveProjectLogo(await exactProject(), form);
  };
  it("saves and removes", async () => {
    expect(await send(new File([png()], "x.png"))).toMatchObject({ ok: true, project: { logo: expect.any(String) } });
    expect(await removeProjectLogo(await exactProject())).toMatchObject({ ok: true, project: { logo: null } });
  });
  it.each([
    ["text with an image's name", () => new File(["hello"], "logo.png", { type: "image/png" }), "Choose a PNG, JPG or WebP image."],
    ["an SVG", () => new File(["<svg/>"], "logo.svg", { type: "image/svg+xml" }), "Choose a PNG, JPG or WebP image."],
    ["an empty file", () => new File([], "logo.png"), "Choose a PNG, JPG or WebP image."],
    ["no file", () => "logo", "Choose a PNG, JPG or WebP image."],
    ["a file that is too big", () => new File([png(), new Uint8Array(512 * 1024)], "logo.png"), "That image is too big."],
  ])("refuses %s", async (_name, body, message) => {
    expect(await send(body())).toEqual({ ok: false, rejected: "invalid", message });
    expect(r2.calls).toEqual([]);
  });
});

describe("the logo's address", () => {
  const get = async (file: string) => GET(new Request("https://fern.test/"), { params: Promise.resolve({ id: (await exactProject()).id, file }) });
  it("gives the owner the picture", async () => {
    const { logo } = await setLogo(userId, await exactProject(), png());
    const response = await get(logo!);
    expect(response.status).toBe(200);
    expect(Object.fromEntries(response.headers)).toMatchObject({ "content-type": "image/png", "x-content-type-options": "nosniff", "cache-control": "private, max-age=86400" });
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(png());
  });
  it("is closed to everyone else", async () => {
    const { logo } = await setLogo(userId, await exactProject(), png());
    r2.calls.length = 0;
    state.user = (await makeUser()).id;
    expect((await get(logo!)).status).toBe(404);
    state.user = "";
    expect((await get(logo!)).status).toBe(401);
    expect(r2.calls).toEqual([]);
  });
  it("is missing for an old logo, a file that is gone, and with storage off", async () => {
    const old = (await setLogo(userId, await exactProject(), png())).logo!;
    const { logo } = await setLogo(userId, await exactProject(), png("two"));
    expect((await get(old)).status).toBe(404);
    r2.files.clear();
    expect((await get(logo!)).status).toBe(404);
    clearR2Env();
    expect((await get(logo!)).status).toBe(404);
  });
  it("says try later when storage is down", async () => {
    const { logo } = await setLogo(userId, await exactProject(), png());
    r2.fail = { method: "GET", status: 500 };
    const response = await get(logo!);
    expect(response.status).toBe(503);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });
});
