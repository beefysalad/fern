import { describe, expect, it } from "vitest";
import { saveOpenPages, trackOpenPage } from "./open-pages";

describe("saveOpenPages", () => {
  it("saves every open page and reports whether anything is still unsaved", async () => {
    let unsaved = true;
    const untrack = trackOpenPage({ hasUnsaved: () => unsaved, flush: async () => { unsaved = false; } });
    expect(await saveOpenPages()).toBe(true);
    unsaved = true;
    const untrackStuck = trackOpenPage({ hasUnsaved: () => true, flush: async () => { throw new Error("offline"); } });
    expect(await saveOpenPages()).toBe(false);
    untrackStuck();
    untrack();
    expect(await saveOpenPages()).toBe(true);
  });
});
