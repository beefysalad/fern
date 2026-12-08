import { describe, expect, it } from "vitest";
import { saveOpenPages, trackOpenPage, untrackOpenPage, type OpenPage } from "./open-pages";

describe("saveOpenPages", () => {
  it("saves every tracked page and names the ones still unsaved", async () => {
    let unsaved = true;
    const saves: OpenPage = { title: () => "Notes", hasUnsaved: () => unsaved, flush: async () => { unsaved = false; } };
    const stuck: OpenPage = { title: () => "Plan", hasUnsaved: () => true, flush: async () => { throw new Error("offline"); } };
    trackOpenPage(saves);
    trackOpenPage(saves); // tracking twice is harmless
    expect(await saveOpenPages()).toEqual([]);
    trackOpenPage(stuck);
    expect(await saveOpenPages()).toEqual(["Plan"]);
    untrackOpenPage(stuck);
    untrackOpenPage(saves);
    expect(await saveOpenPages()).toEqual([]);
  });
});
