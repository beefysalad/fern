import { readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it, vi } from "vitest";

// No database here: every property read on a model records the call and throws.
const dbCalls = vi.hoisted(() => [] as string[]);
vi.mock("@/lib/db", () => {
  const model = (name: string) =>
    new Proxy({}, { get: (_t, op) => { dbCalls.push(`${name}.${String(op)}`); throw new Error(`DB_TOUCHED ${name}.${String(op)}`); } });
  const db = new Proxy({}, {
    get: (_t, name) => {
      if (name === "then") return undefined;
      if (typeof name === "string" && name.startsWith("$")) { dbCalls.push(name); throw new Error(`DB_TOUCHED ${name}`); }
      return model(String(name));
    },
  });
  return { db };
});
vi.mock("@/server/session", () => ({
  requireUser: vi.fn(async () => { throw new Error("SIGNED_OUT"); }),
  getSessionUser: vi.fn(async () => null),
  unauthorized: () => Response.json({ error: "unauthorized" }, { status: 401 }),
}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({ get: () => undefined, getAll: () => [], set: () => {}, has: () => false }),
}));
vi.mock("@/lib/auth", () => ({ auth: { api: {} } }));

// Spec "Signed-out actions by design": these are reachable without an account on purpose.
const ANONYMOUS: Record<string, string[] | "*"> = {
  "feedback.ts": ["sendFeedback", "fetchComments", "fetchMyFeedback"],
  "oauth-consent.ts": ["allowConsentAction", "denyConsentAction"],
  "site-likes.ts": "*",
};

const dir = dirname(fileURLToPath(import.meta.url));
const files = readdirSync(dir).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts")).sort();

beforeEach(() => { dbCalls.length = 0; });

describe("protected server actions refuse signed-out calls before touching data", () => {
  for (const file of files) {
    const anonymous = ANONYMOUS[file];
    if (anonymous === "*") continue;
    it(`${file}: every export rejects when signed out`, async () => {
      const mod = (await import(/* @vite-ignore */ join(dir, file))) as Record<string, unknown>;
      const names = Object.keys(mod).filter((k) => typeof mod[k] === "function" && !(anonymous ?? []).includes(k));
      for (const name of names) {
        dbCalls.length = 0;
        const fn = mod[name] as (...a: unknown[]) => Promise<unknown>;
        await expect(fn(), `${file}#${name}`).rejects.toThrow("SIGNED_OUT");
        expect(dbCalls, `${file}#${name} touched the database`).toEqual([]);
      }
      expect(names.length + (anonymous ?? []).length, `${file} exports nothing`).toBeGreaterThan(0);
    });
  }

  it("every file with an anonymous entry still exports it", async () => {
    for (const [file, names] of Object.entries(ANONYMOUS)) {
      expect(files).toContain(file);
      if (names === "*") continue;
      const mod = (await import(/* @vite-ignore */ join(dir, file))) as Record<string, unknown>;
      for (const n of names) expect(typeof mod[n], `${file}#${n}`).toBe("function");
    }
  });

  it("oauth-consent returns an error without touching the database", async () => {
    const { allowConsentAction, denyConsentAction } = await import("./oauth-consent");
    const allowed = await allowConsentAction({ oauthQuery: "client_id=x&scope=openid", canWrite: false, areas: [] });
    expect(allowed).toHaveProperty("error");
    expect(await denyConsentAction({ oauthQuery: "a=b" })).toHaveProperty("error");
    expect(dbCalls).toEqual([]);
  });

  it("fetchMyFeedback resolves null signed out without touching the database", async () => {
    const { fetchMyFeedback } = await import("./feedback");
    expect(await fetchMyFeedback()).toBeNull();
    expect(dbCalls).toEqual([]);
  });
});
