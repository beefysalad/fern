import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createKeptLine, createTicketFiler, markedIndex, searchLater, stepKey } from "./palette";
import type { QuickTicket } from "./quick-ticket";

describe("the marked row", () => {
  it("stays on the same row when rows are added above it", () => {
    expect(markedIndex(["task", "form"], "task")).toBe(0);
    expect(markedIndex(["open", "task", "form"], "task")).toBe(1);
  });
  it("is the first row when none was marked, or the marked one is gone", () => {
    expect(markedIndex(["a", "b"], null)).toBe(0);
    expect(markedIndex(["a", "b"], "gone")).toBe(0);
  });
  it("moves up and down around the ends", () => {
    expect(stepKey(["a", "b", "c"], "c", 1)).toBe("a");
    expect(stepKey(["a", "b", "c"], "a", -1)).toBe("c");
    expect(stepKey(["a", "b", "c"], "a", 1)).toBe("b");
    expect(stepKey([], null, 1)).toBeNull();
  });
});

describe("searching while typing", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("asks 200 ms after typing stops, for the trimmed text", async () => {
    const search = vi.fn(async () => ["hit"]);
    const found = vi.fn();
    searchLater("  fe ", search, found);
    await vi.advanceTimersByTimeAsync(199);
    expect(search).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(search).toHaveBeenCalledWith("fe");
    expect(found).toHaveBeenCalledWith("fe", ["hit"]);
  });
  it("does not ask for fewer than two characters", async () => {
    const search = vi.fn(async () => []);
    searchLater(" f ", search, vi.fn());
    await vi.advanceTimersByTimeAsync(1000);
    expect(search).not.toHaveBeenCalled();
  });
  it("asks nothing once stopped, and ignores a reply that comes late", async () => {
    const early = vi.fn(async () => []);
    searchLater("fern", early, vi.fn())();
    await vi.advanceTimersByTimeAsync(1000);
    expect(early).not.toHaveBeenCalled();

    let reply!: (value: string[]) => void;
    const found = vi.fn();
    const stop = searchLater("fern", () => new Promise<string[]>((resolve) => { reply = resolve; }), found);
    await vi.advanceTimersByTimeAsync(200);
    stop();
    reply(["old"]);
    await vi.advanceTimersByTimeAsync(0);
    expect(found).not.toHaveBeenCalled();
  });
  it("keeps quiet when the search fails", async () => {
    const found = vi.fn();
    searchLater("fern", () => Promise.reject(new Error("no")), found);
    await vi.advanceTimersByTimeAsync(200);
    expect(found).not.toHaveBeenCalled();
  });
});

describe("filing a ticket", () => {
  const line: QuickTicket = { key: "FERN", projectId: "p1", projectName: "Fern", type: "BUG", title: "undo gets stuck" };
  const saved = { ok: true as const, ticket: { key: "FERN", number: 18, id: "t18" } };

  it("saves once however often it is asked, and offers Undo, which deletes it", async () => {
    const add = vi.fn(async () => saved);
    const remove = vi.fn();
    const toast = vi.fn<(message: string, undo?: () => void) => void>();
    const file = createTicketFiler();
    const [first, second] = await Promise.all([file(line, { add, remove, toast }), file(line, { add, remove, toast })]);
    expect(first).toEqual({ ok: true });
    expect(second).toEqual({ ok: false, message: "Still saving the last ticket" });
    expect(add).toHaveBeenCalledTimes(1);
    expect(add).toHaveBeenCalledWith({ key: "FERN", id: "p1" }, { type: "BUG", title: "undo gets stuck" });
    expect(toast).toHaveBeenCalledWith("Added FERN-18", expect.any(Function));
    toast.mock.calls[0][1]!();
    expect(remove).toHaveBeenCalledWith(saved.ticket);
  });
  it("gives the reason when it fails, and can be tried again", async () => {
    const add = vi.fn(async () => ({ ok: false as const, message: "That project is no longer there" }));
    const toast = vi.fn();
    const file = createTicketFiler();
    const act = { add, remove: vi.fn(), toast };
    expect(await file(line, act)).toEqual({ ok: false, message: "That project is no longer there" });
    expect(toast).not.toHaveBeenCalled();
    await file(line, act);
    expect(add).toHaveBeenCalledTimes(2);
  });
});

describe("a ticket line that failed after the box was closed", () => {
  const failed = { line: "fern bug: x", problem: "Could not add the ticket. Please try again." };

  it("is given back once", () => {
    const kept = createKeptLine();
    expect(kept.take()).toBeNull();
    kept.keep(failed);
    expect(kept.take()).toEqual(failed);
    expect(kept.take()).toBeNull();
  });
  it("is dropped once that line is filed, but not when another one is", () => {
    const kept = createKeptLine();
    kept.keep(failed);
    kept.filed("trip idea: maps");
    expect(kept.take()).toEqual(failed);
    kept.keep(failed);
    kept.filed("fern bug: x");
    expect(kept.take()).toBeNull();
  });
});
