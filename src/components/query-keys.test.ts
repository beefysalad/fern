import { QueryClient } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

const signOut = vi.fn();
vi.mock("@/lib/auth-client", () => ({ authClient: { signOut: (...a: unknown[]) => signOut(...a) } }));

import { qk, signOutAndClear } from "@/components/query-keys";
import { writeDraft } from "@/lib/fern/page-drafts";

beforeEach(() => {
  signOut.mockReset();
});

describe("qk", () => {
  it("every key starts with its domain then the user id", () => {
    const range = { from: "2026-12-07", to: "2026-12-13" };
    expect(qk.tasks("u1").slice(0, 2)).toEqual(["tasks", "u1"]);
    expect(qk.lists("u1").slice(0, 2)).toEqual(["lists", "u1"]);
    expect(qk.events("u1", range).slice(0, 2)).toEqual(["events", "u1"]);
    expect(qk.habits("u1").slice(0, 2)).toEqual(["habits", "u1"]);
    expect(qk.money("u1", "2026-12").slice(0, 2)).toEqual(["money", "u1"]);
    expect(qk.preferences("u1").slice(0, 2)).toEqual(["preferences", "u1"]);
  });

  it("keys for two users never collide", () => {
    expect(qk.tasks("A")).not.toEqual(qk.tasks("B"));
    expect(qk.money("A", "2026-12")).not.toEqual(qk.money("B", "2026-12"));
    expect(qk.events("A", { from: "x", to: "y" })).not.toEqual(qk.events("B", { from: "x", to: "y" }));
  });
});

describe("signOutAndClear", () => {
  it("cancels in-flight queries, signs out and clears the cache", async () => {
    const qc = new QueryClient();
    qc.setQueryData(qk.tasks("A"), [{ id: 1 }]);
    const cancel = vi.spyOn(qc, "cancelQueries");
    signOut.mockResolvedValue({});

    await signOutAndClear(qc);

    expect(cancel).toHaveBeenCalledTimes(1);
    expect(signOut).toHaveBeenCalledTimes(1);
    expect(qc.getQueryData(qk.tasks("A"))).toBeUndefined();
  });

  it("still clears the cache when sign-out fails", async () => {
    const qc = new QueryClient();
    qc.setQueryData(qk.tasks("A"), [{ id: 1 }]);
    signOut.mockRejectedValue(new Error("network"));

    await expect(signOutAndClear(qc)).rejects.toThrow("network");
    expect(qc.getQueryData(qk.tasks("A"))).toBeUndefined();
  });

  it("rejects when the server answers with an error, keeping page drafts", async () => {
    const store = new Map<string, string>([["fern.page.draft.A.p.t", "{}"]]);
    vi.stubGlobal("localStorage", fakeStorage(store));
    const qc = new QueryClient();
    signOut.mockResolvedValue({ error: { message: "nope" } });
    await expect(signOutAndClear(qc)).rejects.toThrow("nope");
    expect(store.size).toBe(1);
    vi.unstubAllGlobals();
  });

  it("removes every page draft in this browser once signed out, and nothing else", async () => {
    const store = new Map<string, string>([["fern.page.draft.A.p.t", "{}"], ["fern.page.draft.B.q.u", "{}"], ["db-theme", "dark"]]);
    vi.stubGlobal("localStorage", fakeStorage(store));
    signOut.mockResolvedValue({});
    await signOutAndClear(new QueryClient());
    expect([...store.keys()]).toEqual(["db-theme"]);
    // A page closing as the tab leaves cannot write its text back afterwards.
    writeDraft(localStorage, "A", "p", "t", { baseRevision: 1, hash: "h", title: "late", doc: [], at: Date.now() });
    expect([...store.keys()]).toEqual(["db-theme"]);
    vi.unstubAllGlobals();
  });

  it("an in-flight fetch that resolves after sign-out does not repopulate the cache", async () => {
    const qc = new QueryClient();
    let resolve!: (v: string[]) => void;
    const pending = qc.fetchQuery({ queryKey: qk.tasks("A"), queryFn: () => new Promise<string[]>((r) => (resolve = r)) }).catch(() => undefined);
    signOut.mockResolvedValue({});

    await signOutAndClear(qc);
    resolve(["A's task"]);
    await pending;

    expect(qc.getQueryData(qk.tasks("A"))).toBeUndefined();
  });
});

function fakeStorage(m: Map<string, string>) {
  return {
    get length() { return m.size; },
    key: (i: number) => [...m.keys()][i] ?? null,
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  };
}
