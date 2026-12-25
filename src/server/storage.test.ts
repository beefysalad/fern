import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RefusedError } from "@/lib/fern/refused";
import { clearR2Env, fakeR2, setR2Env } from "@/test/fake-r2";
import { accountFolder, deleteFile, deleteFolder, readFile, saveFile, storageReady } from "./storage";

const bytes = (text: string) => new TextEncoder().encode(text);
const DOWN = "Fern could not reach its image storage. Try again in a few minutes.";

beforeEach(() => { vi.spyOn(console, "error").mockImplementation(() => {}); });
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

describe("storage", () => {
  it("is ready only when all four settings are there", () => {
    setR2Env();
    expect(storageReady()).toBe(true);
    for (const name of ["R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET"]) {
      setR2Env();
      vi.stubEnv(name, "");
      expect(storageReady(), name).toBe(false);
    }
  });

  it("refuses to save when it is not set up", async () => {
    clearR2Env();
    await expect(saveFile("a", bytes("x"), "text/plain")).rejects.toThrow(RefusedError);
  });

  it("saves, reads and deletes a file", async () => {
    const r2 = fakeR2();
    await saveFile("users/u/a b+c.png", bytes("picture"), "image/png");
    expect(r2.files.get("users/u/a b+c.png")?.type).toBe("image/png");
    expect(new TextDecoder().decode((await readFile("users/u/a b+c.png"))!)).toBe("picture");
    await deleteFile("users/u/a b+c.png");
    expect(await readFile("users/u/a b+c.png")).toBeNull();
    await expect(deleteFile("users/u/a b+c.png")).resolves.toBeUndefined();
  });

  it.each([403, 500, "offline"] as const)("says storage is unreachable on %s, asking only once", async (status) => {
    const r2 = fakeR2();
    for (const [method, work] of [["PUT", () => saveFile("a", bytes("x"), "text/plain")], ["GET", () => readFile("a")], ["DELETE", () => deleteFile("a")]] as const) {
      r2.fail = { method, status };
      r2.calls.length = 0;
      const failed = await work().catch((error: unknown) => error);
      expect(failed).toBeInstanceOf(RefusedError);
      expect((failed as Error).message).toBe(DOWN);
      expect(r2.calls).toHaveLength(1);
    }
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toMatch(/key-id|key-secret/);
  });

  it("says the same when the answer stops halfway", async () => {
    const r2 = fakeR2();
    r2.fail = { method: "GET", status: "cut" };
    await expect(readFile("a")).rejects.toThrow(DOWN);
    await expect(deleteFolder(accountFolder("u"))).rejects.toThrow(DOWN);
  });

  it("empties one account's folder, however many pages it has", async () => {
    const r2 = fakeR2({ pageSize: 2 });
    for (const key of ["users/u/1", "users/u/2", "users/u/logos/3", "users/u/logos/4", "users/u/5", "users/u2/1"]) await saveFile(key, bytes("x"), "text/plain");
    expect(await deleteFolder(accountFolder("u"))).toBe(5);
    expect([...r2.files.keys()]).toEqual(["users/u2/1"]);
  });

  it.each(["", "/", "users/", "users//", "users/u"])("refuses to empty %j, which is not one account's folder", async (prefix) => {
    const r2 = fakeR2();
    await saveFile("users/u/1", bytes("x"), "text/plain");
    await expect(deleteFolder(prefix)).rejects.toThrow("Not one account's folder");
    expect(r2.files.size).toBe(1);
  });
});
