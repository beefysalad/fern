import { afterEach, describe, expect, it } from "vitest";
import { dropNoteDrafts, keepNoteDraft, noteDraft, noteDraftId } from "./note-drafts";
import { pagesNeedingPerson, saveOpenPages, unstoredPrint } from "./open-pages";

const mine = noteDraftId("t1");
afterEach(() => { dropNoteDrafts("t1"); dropNoteDrafts("t2"); });

describe("a note that was typed and not sent", () => {
  it("is kept, and signing out asks about it instead of sending it", async () => {
    keepNoteDraft(mine, "FERN-1", "Half a thought");
    expect(noteDraft(mine)).toBe("Half a thought");
    expect(await saveOpenPages()).toEqual([]);
    expect(pagesNeedingPerson()).toEqual(["FERN-1 note"]);
    const print = unstoredPrint();
    keepNoteDraft(mine, "FERN-1", "Half a thought more");
    expect(unstoredPrint()).not.toBe(print);
  });

  it("is over once it is sent or emptied, or its ticket is deleted", () => {
    keepNoteDraft(mine, "FERN-1", "x");
    keepNoteDraft(mine, "FERN-1", "  ");
    expect([noteDraft(mine), pagesNeedingPerson()]).toEqual([null, []]);
    keepNoteDraft(mine, "FERN-1", "x");
    keepNoteDraft(noteDraftId("t1", "n1"), "FERN-1", "y");
    keepNoteDraft(noteDraftId("t2"), "FERN-2", "z");
    dropNoteDrafts("t1");
    expect(pagesNeedingPerson()).toEqual(["FERN-2 note"]);
  });
});
