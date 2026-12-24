import { QueryClient } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

const signOut = vi.fn();
vi.mock("@/lib/auth-client", () => ({ authClient: { signOut: (...a: unknown[]) => signOut(...a) } }));

import { qk, signOutAndClear, unsavedTextPrint } from "@/components/query-keys";
import { writeDraft } from "@/lib/fern/page-drafts";
import { writeCopy } from "@/lib/fern/ticket-drafts";

beforeEach(() => {
  signOut.mockReset();
});

describe("qk", () => {
  it("every key starts with its domain then the user id", () => {
    expect(qk.habits("u1").slice(0, 2)).toEqual(["habits", "u1"]);
    expect(qk.money("u1", "2026-12").slice(0, 2)).toEqual(["money", "u1"]);
    expect(qk.preferences("u1").slice(0, 2)).toEqual(["preferences", "u1"]);
  });

  it("keys for two users never collide", () => {
    expect(qk.habits("A")).not.toEqual(qk.habits("B"));
    expect(qk.money("A", "2026-12")).not.toEqual(qk.money("B", "2026-12"));
  });

  it("keeps projects, one project's tickets and one ticket apart", () => {
    expect(qk.projects("u1")).toEqual(["projects", "u1"]);
    expect(qk.tickets("u1", "FERN")).toEqual(["tickets", "u1", "list", "FERN"]);
    expect(qk.ticket("u1", "FERN", 12)).toEqual(["tickets", "u1", "one", "FERN", 12]);
  });

  it("has no keys for domains that no longer use the query cache", () => {
    const keys = Object.keys(qk);
    for (const gone of ["tasks", "lists", "events"]) expect(keys).not.toContain(gone);
  });
});

describe("signOutAndClear", () => {
  // Before the tests below, because signing out stops this tab writing any more text.
  it("describes unsaved page and ticket text together, so a warning covers both", () => {
    const store = fakeStorage(new Map());
    expect(unsavedTextPrint(store)).toBe("");
    writeCopy(store, "A", "t1", "tab", { field: "title", projectKey: "FERN", text: "typed", baseText: "", baseRevision: null, at: Date.now() });
    const ticket = unsavedTextPrint(store);
    writeDraft(store, "A", "p", "t", { baseRevision: 1, hash: "h", title: "x", doc: [], at: Date.now() });
    expect(new Set(["", ticket, unsavedTextPrint(store)]).size).toBe(3);
    expect(unsavedTextPrint(store)).toContain(ticket);
  });

  it("cancels in-flight queries, signs out and clears the cache", async () => {
    const qc = new QueryClient();
    qc.setQueryData(qk.habits("A"), [{ id: 1 }]);
    const cancel = vi.spyOn(qc, "cancelQueries");
    signOut.mockResolvedValue({});

    await signOutAndClear(qc);

    expect(cancel).toHaveBeenCalledTimes(1);
    expect(signOut).toHaveBeenCalledTimes(1);
    expect(qc.getQueryData(qk.habits("A"))).toBeUndefined();
  });

  it("still clears the cache when sign-out fails", async () => {
    const qc = new QueryClient();
    qc.setQueryData(qk.habits("A"), [{ id: 1 }]);
    signOut.mockRejectedValue(new Error("network"));

    await expect(signOutAndClear(qc)).rejects.toThrow("network");
    expect(qc.getQueryData(qk.habits("A"))).toBeUndefined();
  });

  it("rejects when the server answers with an error, keeping unsaved text", async () => {
    const store = new Map<string, string>([["fern.page.draft.A.p.t", "{}"], ["fern.ticket.draft.A.new", "{}"]]);
    vi.stubGlobal("localStorage", fakeStorage(store));
    const qc = new QueryClient();
    signOut.mockResolvedValue({ error: { message: "nope" } });
    await expect(signOutAndClear(qc)).rejects.toThrow("nope");
    expect(store.size).toBe(2);
    vi.unstubAllGlobals();
  });

  it("removes every page draft and ticket text in this browser once signed out, and nothing else", async () => {
    const store = new Map<string, string>([["fern.ticket.draft.A.new", "{}"], ["fern.ticket.draft.B.t.tab.title", "{}"], ["fern.page.draft.A.p.t", "{}"], ["fern.page.draft.B.q.u", "{}"], ["db-theme", "dark"]]);
    vi.stubGlobal("localStorage", fakeStorage(store));
    signOut.mockResolvedValue({});
    await signOutAndClear(new QueryClient());
    expect([...store.keys()]).toEqual(["db-theme"]);
    // A page closing as the tab leaves cannot write its text back afterwards.
    writeDraft(localStorage, "A", "p", "t", { baseRevision: 1, hash: "h", title: "late", doc: [], at: Date.now() });
    writeCopy(localStorage, "A", "t", "tab", { field: "title", projectKey: "FERN", text: "late", baseText: "", baseRevision: null, at: Date.now() });
    expect([...store.keys()]).toEqual(["db-theme"]);
    vi.unstubAllGlobals();
  });

  it("an in-flight fetch that resolves after sign-out does not repopulate the cache", async () => {
    const qc = new QueryClient();
    let resolve!: (v: string[]) => void;
    const pending = qc.fetchQuery({ queryKey: qk.habits("A"), queryFn: () => new Promise<string[]>((r) => (resolve = r)) }).catch(() => undefined);
    signOut.mockResolvedValue({});

    await signOutAndClear(qc);
    resolve(["A's task"]);
    await pending;

    expect(qc.getQueryData(qk.habits("A"))).toBeUndefined();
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
