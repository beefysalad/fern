import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PageSaver, type SaveCall, type SaveReply, type SaveStatus } from "./page-saver";

const doc = (n: string) => [{ id: n, type: "paragraph" }];
let ids = 0;
function setup(save: (c: SaveCall) => Promise<SaveReply>) {
  const statuses: SaveStatus[] = [];
  const conflicts: number[] = [];
  const saver = new PageSaver({ revision: 1, save, onStatus: (s) => statuses.push(s), onConflict: (l) => conflicts.push(l.revision), newId: () => `id${++ids}` });
  return { saver, statuses, conflicts };
}

beforeEach(() => { vi.useFakeTimers(); ids = 0; });
afterEach(() => vi.useRealTimers());

describe("PageSaver", () => {
  it("waits for typing to pause, then saves the latest text once", async () => {
    const save = vi.fn(async (c: SaveCall): Promise<SaveReply> => ({ ok: true, revision: c.baseRevision + 1 }));
    const { saver, statuses } = setup(save);
    saver.edit({ doc: doc("a") });
    await vi.advanceTimersByTimeAsync(500);
    saver.edit({ doc: doc("b") });
    await vi.advanceTimersByTimeAsync(700);
    expect(save).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(200);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0][0]).toMatchObject({ doc: doc("b"), baseRevision: 1 });
    expect(statuses.at(-1)).toBe("saved");
    expect(saver.hasUnsaved).toBe(false);
  });

  it("sends the next save with the new revision, one at a time, in order", async () => {
    let release: (r: SaveReply) => void = () => {};
    const calls: SaveCall[] = [];
    const save = (c: SaveCall) => { calls.push(c); return new Promise<SaveReply>((res) => { release = res; }); };
    const { saver } = setup(save);
    saver.edit({ title: "one" });
    await vi.advanceTimersByTimeAsync(800);
    saver.edit({ title: "two" });
    await vi.advanceTimersByTimeAsync(800);
    expect(calls).toHaveLength(1); // The second waits for the first.
    release({ ok: true, revision: 2 });
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toHaveLength(2);
    expect(calls[1]).toMatchObject({ title: "two", baseRevision: 2 });
    release({ ok: true, revision: 3 });
    await vi.advanceTimersByTimeAsync(0);
    expect(saver.hasUnsaved).toBe(false);
  });

  it("retries a failed save with the same id and keeps newer edits for afterwards", async () => {
    const calls: SaveCall[] = [];
    let fail = true;
    const save = async (c: SaveCall): Promise<SaveReply> => { calls.push(c); if (fail) throw new Error("offline"); return { ok: true, revision: c.baseRevision + 1 }; };
    const { saver, statuses } = setup(save);
    saver.edit({ doc: doc("first") });
    await vi.advanceTimersByTimeAsync(800);
    expect(statuses.at(-1)).toBe("retrying");
    saver.edit({ doc: doc("second") }); // Typed while offline.
    fail = false;
    await vi.advanceTimersByTimeAsync(2000);
    expect(calls[1].saveId).toBe(calls[0].saveId);
    expect(calls[1].doc).toEqual(doc("first"));
    expect(calls.at(-1)).toMatchObject({ doc: doc("second"), baseRevision: 2 });
    expect(statuses.at(-1)).toBe("saved");
  });

  it("tells a retrying save apart from unsaved text only the person can resolve", async () => {
    let reply: () => Promise<SaveReply> = async () => { throw new Error("offline"); };
    const { saver } = setup(() => reply());
    saver.edit({ doc: doc("a") });
    await vi.advanceTimersByTimeAsync(800);
    expect(saver).toMatchObject({ hasUnsaved: true, waitsForPerson: false }); // retrying by itself
    reply = async () => ({ ok: false, rejected: "invalid" });
    await vi.advanceTimersByTimeAsync(2000);
    expect(saver).toMatchObject({ hasUnsaved: true, waitsForPerson: true }); // refused: no retry will send it
    const conflicted = setup(async () => ({ ok: false, conflict: true, latest: { title: "t", doc: [], revision: 5 } })).saver;
    conflicted.edit({ title: "mine" });
    await vi.advanceTimersByTimeAsync(800);
    expect(conflicted).toMatchObject({ hasUnsaved: true, waitsForPerson: true });
  });

  it("stops and reports a conflict, and ignores further edits", async () => {
    const save = vi.fn(async (): Promise<SaveReply> => ({ ok: false, conflict: true, latest: { title: "t", doc: [], revision: 5 } }));
    const { saver, statuses, conflicts } = setup(save);
    saver.edit({ title: "mine" });
    await vi.advanceTimersByTimeAsync(800);
    expect(statuses.at(-1)).toBe("conflict");
    expect(conflicts).toEqual([5]);
    saver.edit({ title: "more" });
    await vi.advanceTimersByTimeAsync(5000);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("drops content the server refuses for good, so a corrected edit still saves", async () => {
    const calls: SaveCall[] = [];
    const save = async (c: SaveCall): Promise<SaveReply> => {
      calls.push(c);
      return c.doc?.[0].id === "bad" ? { ok: false, rejected: "invalid" } : { ok: true, revision: c.baseRevision + 1 };
    };
    const { saver, statuses } = setup(save);
    saver.edit({ doc: doc("bad") });
    await vi.advanceTimersByTimeAsync(800);
    expect(statuses.at(-1)).toBe("invalid");
    saver.edit({ doc: doc("fixed") });
    await vi.advanceTimersByTimeAsync(800);
    expect(calls.map((c) => c.doc?.[0].id)).toEqual(["bad", "fixed"]);
    expect(statuses.at(-1)).toBe("saved");
  });

  it("keeps a rejected title and body unsaved, merges them into the next edit, and does not report Saved", async () => {
    const calls: SaveCall[] = [];
    const save = async (c: SaveCall): Promise<SaveReply> => {
      calls.push(c);
      return c.doc?.[0].id === "bad" ? { ok: false, rejected: "invalid" } : { ok: true, revision: c.baseRevision + 1 };
    };
    const { saver, statuses } = setup(save);
    saver.edit({ title: "New title" });
    saver.edit({ doc: doc("bad") });
    await vi.advanceTimersByTimeAsync(800);
    expect(statuses.at(-1)).toBe("invalid");
    expect(saver.hasUnsaved).toBe(true);
    await saver.flush(); // A blur must not turn "not saved" into "saved".
    expect(statuses.at(-1)).toBe("invalid");
    expect(calls).toHaveLength(1);
    saver.edit({ doc: doc("fixed") });
    await vi.advanceTimersByTimeAsync(800);
    expect(calls[1]).toMatchObject({ title: "New title", doc: doc("fixed") });
    expect(saver.hasUnsaved).toBe(false);
  });

  it("sends a correction typed while the refused save was still in flight", async () => {
    const calls: SaveCall[] = [];
    let release: (r: SaveReply) => void = () => {};
    const save = (c: SaveCall) => { calls.push(c); return calls.length === 1 ? new Promise<SaveReply>((res) => { release = res; }) : Promise.resolve<SaveReply>({ ok: true, revision: c.baseRevision + 1 }); };
    const { saver, statuses } = setup(save);
    saver.edit({ doc: doc("bad") });
    await vi.advanceTimersByTimeAsync(800);
    saver.edit({ doc: doc("fixed") });
    release({ ok: false, rejected: "invalid" });
    await vi.advanceTimersByTimeAsync(1000);
    expect(calls.map((c) => c.doc?.[0].id)).toEqual(["bad", "fixed"]);
    expect(statuses.at(-1)).toBe("saved");
    expect(saver.hasUnsaved).toBe(false);
  });

  it("saves a rename on its own while the body stays refused and unsaved", async () => {
    const calls: SaveCall[] = [];
    const save = async (c: SaveCall): Promise<SaveReply> => {
      calls.push(c);
      return c.doc?.[0].id === "bad" ? { ok: false, rejected: "invalid" } : { ok: true, revision: c.baseRevision + 1 };
    };
    const { saver, statuses } = setup(save);
    saver.edit({ doc: doc("bad") });
    await vi.advanceTimersByTimeAsync(800);
    saver.edit({ title: "Renamed" });
    await vi.advanceTimersByTimeAsync(800);
    expect(calls[1]).toEqual(expect.objectContaining({ title: "Renamed" }));
    expect(calls[1].doc).toBeUndefined();
    expect(statuses.at(-1)).toBe("invalid");
    expect(saver.hasUnsaved).toBe(true);
  });

  it("does not report a draft as safe to clear while a refused body is still held", async () => {
    const saved: boolean[] = [];
    const save = async (c: SaveCall): Promise<SaveReply> => (c.doc?.[0].id === "bad" ? { ok: false, rejected: "invalid" } : { ok: true, revision: c.baseRevision + 1 });
    const saver = new PageSaver({ revision: 1, save, onStatus: () => {}, onConflict: () => {}, onSaved: (s) => saved.push(s.moreWaiting), newId: () => "id" });
    saver.edit({ doc: doc("bad") });
    await vi.advanceTimersByTimeAsync(800);
    saver.edit({ title: "Renamed" });
    await vi.advanceTimersByTimeAsync(800);
    expect(saved).toEqual([true]);
  });

  it("keeps a held body when a later rename is rejected too", async () => {
    let n = 0;
    const calls: SaveCall[] = [];
    const save = async (c: SaveCall): Promise<SaveReply> => { calls.push(c); n++; return n === 1 ? { ok: false, rejected: "invalid" } : n === 2 ? { ok: false, rejected: "missing" } : { ok: true, revision: 2 }; };
    const { saver } = setup(save);
    saver.edit({ doc: doc("bad") });
    await vi.advanceTimersByTimeAsync(800);
    saver.edit({ title: "T" });
    await vi.advanceTimersByTimeAsync(800);
    saver.edit({ title: "T2" });
    await vi.advanceTimersByTimeAsync(800);
    expect(calls[2]).toMatchObject({ title: "T2" });
    expect(calls[2].doc).toBeUndefined();
    expect(saver.hasUnsaved).toBe(true); // The refused body is still held, not lost.
    saver.edit({ doc: doc("fixed") });
    await vi.advanceTimersByTimeAsync(800);
    expect(calls[3].doc).toEqual(doc("fixed"));
    expect(saver.hasUnsaved).toBe(false);
  });

  it("stops when the page is gone", async () => {
    const save = vi.fn(async (...args: [SaveCall]): Promise<SaveReply> => (args.length ? { ok: false, rejected: "missing" } : { ok: false, rejected: "missing" }));
    const { saver, statuses } = setup(save);
    saver.edit({ title: "x" });
    await vi.advanceTimersByTimeAsync(800);
    expect(statuses.at(-1)).toBe("missing");
    expect(saver.hasUnsaved).toBe(true);
    await vi.advanceTimersByTimeAsync(5000);
    expect(save).toHaveBeenCalledTimes(1); // No retry loop.
    saver.edit({ title: "y" }); // Once the page is restored, the next edit saves.
    await vi.advanceTimersByTimeAsync(800);
    expect(save).toHaveBeenCalledTimes(2);
    expect(save.mock.calls[1][0]).toMatchObject({ title: "y" });
  });

  it("flush saves immediately, and dispose stops the timers", async () => {
    const save = vi.fn(async (c: SaveCall): Promise<SaveReply> => ({ ok: true, revision: c.baseRevision + 1 }));
    const { saver } = setup(save);
    saver.edit({ title: "x" });
    await saver.flush();
    expect(save).toHaveBeenCalledTimes(1);
    saver.edit({ title: "y" });
    saver.dispose();
    await vi.advanceTimersByTimeAsync(5000);
    expect(save).toHaveBeenCalledTimes(1);
  });
});
