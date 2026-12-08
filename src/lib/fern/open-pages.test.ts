import { describe, expect, it } from "vitest";
import { saveOpenPages, trackOpenPage, untrackOpenPage, type OpenPage } from "./open-pages";

const page = (title: string, unsaved: () => boolean, flush: () => Promise<unknown> = async () => undefined): OpenPage => ({ title: () => title, hasUnsaved: unsaved, flush });

describe("saveOpenPages", () => {
  it("saves every tracked page and names the ones still unsaved", async () => {
    let unsaved = true;
    const saves = page("Notes", () => unsaved, async () => { unsaved = false; });
    const stuck = page("Plan", () => true, async () => { throw new Error("offline"); });
    trackOpenPage("p1", saves);
    trackOpenPage("p1", saves); // tracking twice is harmless
    expect(await saveOpenPages()).toEqual([]);
    trackOpenPage("p2", stuck);
    expect(await saveOpenPages()).toEqual(["Plan"]);
    untrackOpenPage("p2", stuck);
    untrackOpenPage("p1", saves);
    expect(await saveOpenPages()).toEqual([]);
  });

  it("a page opened again replaces its old editor, which can no longer remove the new one", async () => {
    const old = page("Old", () => true);
    const fresh = page("Fresh", () => false);
    trackOpenPage("p", old);
    trackOpenPage("p", fresh);
    expect(await saveOpenPages()).toEqual([]);
    untrackOpenPage("p", old); // the old editor's late cleanup
    trackOpenPage("p", page("Fresh again", () => true));
    expect(await saveOpenPages()).toEqual(["Fresh again"]);
    untrackOpenPage("p", fresh);
  });
});
