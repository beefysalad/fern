import { afterEach, describe, expect, it, vi } from "vitest";
import { keepNoteDraft, markNoteDrafts, noteDraft, noteDraftId } from "./note-drafts";
import { pagesNeedingPerson, saveOpenPages, unstoredPrint } from "./open-pages";

const mine = noteDraftId("t1");
afterEach(() => { for (const id of [mine, noteDraftId("t1", "n1"), noteDraftId("t2")]) keepNoteDraft(id, "", null); vi.unstubAllGlobals(); });

describe("a note that was typed and not sent", () => {
  it("is kept, and signing out asks about it instead of sending it", async () => {
    keepNoteDraft(mine, "FERN-1", "Half a thought");
    expect(noteDraft(mine)).toEqual({ text: "Half a thought", previous: "" });
    expect(await saveOpenPages()).toEqual([]);
    expect(pagesNeedingPerson()).toEqual(["FERN-1 note"]);
    const print = unstoredPrint();
    keepNoteDraft(mine, "FERN-1", "Half a thought more");
    expect(unstoredPrint()).not.toBe(print);
  });

  it("is over once it is sent or emptied", () => {
    keepNoteDraft(mine, "FERN-1", "x");
    keepNoteDraft(mine, "FERN-1", "  ");
    expect([noteDraft(mine), pagesNeedingPerson()]).toEqual([null, []]);
  });

  it("is not asked about while its ticket is deleted, and is again once that is undone", () => {
    keepNoteDraft(noteDraftId("t1", "n1"), "FERN-1", "y", "old");
    keepNoteDraft(noteDraftId("t2"), "FERN-2", "z");
    markNoteDrafts("t1", true);
    expect(pagesNeedingPerson()).toEqual(["FERN-2 note"]);
    markNoteDrafts("t1", false);
    expect(pagesNeedingPerson().sort()).toEqual(["FERN-1 note", "FERN-2 note"]);
    expect(noteDraft(noteDraftId("t1", "n1"))).toEqual({ text: "y", previous: "old" });
  });

  it("makes closing the tab ask first, until it is gone", () => {
    const listeners = new Set<(e: unknown) => void>();
    vi.stubGlobal("window", { addEventListener: (_: string, l: (e: unknown) => void) => listeners.add(l), removeEventListener: (_: string, l: (e: unknown) => void) => listeners.delete(l) });
    const asks = () => { const preventDefault = vi.fn(); listeners.forEach((l) => l({ preventDefault })); return preventDefault.mock.calls.length > 0; };
    keepNoteDraft(mine, "FERN-1", "x");
    expect(asks()).toBe(true);
    markNoteDrafts("t1", true);
    expect(asks()).toBe(false);
    markNoteDrafts("t1", false);
    keepNoteDraft(mine, "FERN-1", null);
    expect(asks()).toBe(false);
  });
});
