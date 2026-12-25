import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DraftStore } from "./page-drafts";
import type { NewTicketDraft, TextCopy } from "./ticket-drafts";

function memory(): DraftStore & { keys: () => string[] } {
  const data = new Map<string, string>();
  return {
    get length() { return data.size; },
    key: (i) => [...data.keys()][i] ?? null,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
    keys: () => [...data.keys()],
  };
}

const DAY = 86_400_000;
const NOW = 100 * DAY;
const draft = (over: Partial<NewTicketDraft> = {}): NewTicketDraft => ({
  key: "FERN", projectId: "p1", title: "Undo gets stuck", description: "- [ ] a", type: "BUG", status: "NEXT", showOnToday: false,
  fields: { labels: ["ui"], priority: "HIGH" }, at: NOW, ...over,
});
const copy = (over: Partial<TextCopy> = {}): TextCopy => ({ field: "description", projectKey: "FERN", text: "mine", baseText: "start", baseRevision: 3, at: NOW, ...over });

// Signing out stops a tab for good, so each test gets a module of its own.
let d: typeof import("./ticket-drafts");
let store: ReturnType<typeof memory>;
beforeEach(async () => {
  vi.resetModules();
  d = await import("./ticket-drafts");
  store = memory();
});

describe("the draft of a new ticket", () => {
  it("comes back as it was, one per person", () => {
    expect(d.readNewDraft(store, "u1", NOW)).toBeNull();
    d.writeNewDraft(store, "u1", draft({ title: "older" }));
    d.writeNewDraft(store, "u1", draft());
    expect(d.readNewDraft(store, "u1", NOW)).toEqual(draft());
    expect(d.readNewDraft(store, "u2", NOW)).toBeNull();
    d.clearNewDraft(store, "u2");
    expect(d.readNewDraft(store, "u1", NOW)).toEqual(draft());
    d.clearNewDraft(store, "u1");
    expect(store.length).toBe(0);
  });

  it("is ignored when it cannot be read or is over 30 days old", () => {
    d.writeNewDraft(store, "u1", draft());
    const [key] = store.keys();
    const without = (name: string) => JSON.stringify({ ...draft(), [name]: undefined });
    for (const bad of [
      "{nope", "null", "7", "[]", ...Object.keys(draft()).map(without),
      JSON.stringify({ ...draft(), type: "STORY" }), JSON.stringify({ ...draft(), status: "toString" }), JSON.stringify({ ...draft(), fields: [] }),
    ]) {
      store.setItem(key, bad);
      expect(d.readNewDraft(store, "u1", NOW), bad).toBeNull();
    }
    d.writeNewDraft(store, "u1", draft());
    expect(d.readNewDraft(store, "u1", NOW + 30 * DAY)).not.toBeNull();
    expect(d.readNewDraft(store, "u1", NOW + 30 * DAY + 1)).toBeNull();
    expect(store.keys()).toEqual([]); // not kept on a shared device either
  });

  it("reads the one blocking ticket of a draft from before there could be several", () => {
    d.writeNewDraft(store, "u1", draft({ fields: { blockedBy: 12 } as never }));
    expect(d.readNewDraft(store, "u1", NOW)?.fields).toEqual({ blockedBy: [12] });
    d.writeNewDraft(store, "u1", draft({ fields: { blockedBy: null, branch: "b" } as never }));
    expect(d.readNewDraft(store, "u1", NOW)?.fields).toEqual({ branch: "b" });
  });

  it("loses only the damaged fields, so it cannot break the form", () => {
    const good = { labels: ["ui"], priority: "HIGH", size: null, blockedBy: [3], relatesTo: [4, 5], parent: 6, startDate: "2026-12-30", issueUrl: "https://github.com/a/b/issues/1", branch: "b", dueDate: "2026-12-31", prUrl: null, shipsIn: "1.2", environment: "Mac", pageId: "p", linkUrl: "https://x.test" };
    d.writeNewDraft(store, "u1", draft({ fields: good as NewTicketDraft["fields"] }));
    expect(d.readNewDraft(store, "u1", NOW)?.fields).toEqual(good);
    const bad = { labels: "x", priority: "SOON", size: 1, blockedBy: "3", relatesTo: [1, "2"], parent: "6", branch: {}, dueDate: 5, extra: true, environment: "Mac" };
    d.writeNewDraft(store, "u1", draft({ fields: bad as never }));
    expect(d.readNewDraft(store, "u1", NOW)).toEqual(draft({ fields: { environment: "Mac" } }));
    d.writeNewDraft(store, "u1", draft({ type: "EPIC", fields: { priority: "URGENT" } }));
    expect(d.readNewDraft(store, "u1", NOW)).toEqual(draft({ type: "EPIC", fields: { priority: "URGENT" } }));
    d.writeNewDraft(store, "u1", draft({ fields: { labels: ["a", 1] } as never }));
    expect(d.readNewDraft(store, "u1", NOW)?.fields).toEqual({});
  });
});

describe("copies of unsaved ticket text", () => {
  it("are kept per tab and field, and found from other tabs, newest first", () => {
    d.writeCopy(store, "u1", "t1", "tabA", copy({ at: NOW - 2 }));
    d.writeCopy(store, "u1", "t1", "tabA", copy({ field: "title", text: "Name", baseText: "Old", baseRevision: null, at: NOW - 1 }));
    d.writeCopy(store, "u1", "t1", "tabB", copy({ at: NOW }));
    expect(d.findCopies(store, "u1", "t1", "tabC", NOW)).toEqual([
      { tabId: "tabB", copy: copy({ at: NOW }) },
      { tabId: "tabA", copy: copy({ field: "title", text: "Name", baseText: "Old", baseRevision: null, at: NOW - 1 }) },
      { tabId: "tabA", copy: copy({ at: NOW - 2 }) },
    ]);
    expect(d.findCopies(store, "u1", "t1", "tabA", NOW).map((c) => c.tabId)).toEqual(["tabB"]);
    d.clearCopy(store, "u1", "t1", "tabA", "title");
    expect(d.findCopies(store, "u1", "t1", "tabB", NOW).map((c) => c.copy.field)).toEqual(["description"]);
  });

  it("never mix people or tickets, or take the new ticket's draft for a copy", () => {
    d.writeCopy(store, "u1", "t1", "tab", copy());
    d.writeNewDraft(store, "u1", draft());
    expect(d.findCopies(store, "u2", "t1", "x", NOW)).toEqual([]);
    expect(d.findCopies(store, "u1", "t2", "x", NOW)).toEqual([]);
    expect(d.findCopies(store, "u1", "new", "x", NOW)).toEqual([]);
  });

  it("skip unreadable ones, and drop those and any over 30 days old", () => {
    d.writeCopy(store, "u1", "t1", "bad", copy());
    store.setItem(store.keys()[0], "{nope");
    d.writeCopy(store, "u1", "t1", "odd", copy({ field: "status" as "title" }));
    d.writeCopy(store, "u1", "t2", "old", copy({ at: NOW - 30 * DAY - 1 }));
    d.writeCopy(store, "u1", "t1", "kept", copy({ at: NOW - 30 * DAY }));
    store.setItem("fern.page.draft.u1.p.t", "{nope");
    expect(d.findCopies(store, "u1", "t1", "x", NOW).map((c) => c.tabId)).toEqual(["kept"]);
    expect(store.keys().filter((k) => /\.(bad|odd|old)\./.test(k))).toEqual([]);
    expect(store.keys()).toHaveLength(2);
  });
});

describe("copies of tickets that are gone", () => {
  const print = () => d.ticketDraftsFingerprint(store, NOW);

  it("stay for Undo but are not warned about, until the ticket is back", () => {
    d.writeCopy(store, "u1", "t1", "tabA", copy());
    const one = print();
    d.writeCopy(store, "u1", "t2", "tabA", copy());
    d.writeCopy(store, "u1", "t2", "tabB", copy({ field: "title" }));
    const all = print();
    d.markCopies(store, "u1", "t2", { gone: true }, NOW);
    expect(print()).toBe(one);
    expect(d.findCopies(store, "u1", "t2", "x", NOW)).toHaveLength(2);
    d.markCopies(store, "u1", "t2", { gone: false }, NOW);
    expect(print()).toBe(all);
  });

  it("go with their project, and nothing else does", () => {
    d.writeCopy(store, "u1", "t1", "tab", copy());
    d.writeCopy(store, "u1", "t2", "tab", copy({ projectKey: "TRIP" }));
    d.writeCopy(store, "u2", "t3", "tab", copy());
    d.writeNewDraft(store, "u1", draft());
    d.clearProjectCopies(store, "u1", "FERN", NOW);
    expect(store.keys()).toEqual(["fern.ticket.draft.u1.t2.tab.description", "fern.ticket.draft.u2.t3.tab.description", "fern.ticket.draft.u1.new"]);
  });
});

describe("signing out", () => {
  it("removes every account's ticket text and nothing else, and nothing is written afterwards", () => {
    store.setItem("db-theme", "dark");
    d.writeCopy(store, "u1", "t1", "tab", copy());
    d.writeNewDraft(store, "u2", draft());
    d.clearTicketDrafts(store);
    expect(store.keys()).toEqual(["db-theme"]);
    d.writeCopy(store, "u1", "t1", "tab", copy());
    d.writeNewDraft(store, "u1", draft());
    expect(store.keys()).toEqual(["db-theme"]);
  });

  it("has a fingerprint that is empty without text, and changes when any text is added, edited or removed", () => {
    const print = () => d.ticketDraftsFingerprint(store, NOW);
    expect(print()).toBe("");
    d.writeCopy(store, "u1", "t1", "tab", copy());
    const one = print();
    d.writeCopy(store, "u1", "t1", "tab", copy({ text: "mind" })); // the same length, at the same time
    const edited = print();
    d.writeNewDraft(store, "u1", draft());
    const both = print();
    d.writeNewDraft(store, "u1", draft({ description: "other" }));
    expect(new Set(["", one, edited, both, print()]).size).toBe(5);
    expect(print()).not.toContain("other"); // text stays out of it
    d.clearNewDraft(store, "u1");
    expect(print()).toBe(edited);
    store.setItem(store.keys()[0], "{nope");
    expect(print()).toBe(""); // could not be offered back, so there is nothing to warn about
  });
});

it("storage that is full or blocked never breaks typing", () => {
  const refuse = () => { throw new Error("blocked"); };
  const blocked = { get length(): number { return refuse(); }, key: refuse, getItem: refuse, setItem: refuse, removeItem: refuse };
  expect(() => {
    d.writeCopy(blocked, "u1", "t1", "tab", copy());
    d.writeNewDraft(blocked, "u1", draft());
    d.clearCopy(blocked, "u1", "t1", "tab", "title");
    d.clearNewDraft(blocked, "u1");
    d.clearTicketDrafts(blocked);
  }).not.toThrow();
  expect(d.readNewDraft(blocked, "u1")).toBeNull();
  expect(d.findCopies(blocked, "u1", "t1", "x")).toEqual([]);
  expect(d.ticketDraftsFingerprint(blocked)).toBe("");
});
