import { describe, expect, it } from "vitest";
import { pagesNeedingPerson, saveOpenPages, trackOpenPage, untrackOpenPage, type OpenPage } from "./open-pages";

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

  it("opening a page again keeps an older editor that is still saving, and each editor removes only itself", async () => {
    let oldSaving = true;
    const old = page("Notes", () => oldSaving, async () => { throw new Error("offline"); });
    const fresh = page("Notes", () => false);
    trackOpenPage("p", old);
    trackOpenPage("p", fresh); // reopened while the old editor's save still retries
    expect(await saveOpenPages()).toEqual(["Notes"]);
    oldSaving = false;
    untrackOpenPage("p", old); // its save landed
    expect(await saveOpenPages()).toEqual([]);
    untrackOpenPage("p", fresh);
  });
});

describe("pages that need the person", () => {
  it("are not counted as retryable, but stay listed so sign-out can say what it would delete", async () => {
    const held: OpenPage = { ...page("Plan", () => true), needsPerson: () => true };
    trackOpenPage("h", held);
    expect(await saveOpenPages()).toEqual([]);
    expect(pagesNeedingPerson()).toEqual(["Plan"]);
    untrackOpenPage("h", held);
    expect(pagesNeedingPerson()).toEqual([]);
  });
});
