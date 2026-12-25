import { afterEach, describe, expect, it, vi } from "vitest";
import type { DraftStore } from "./page-drafts";
import { NewTicketForm, openNewTicket } from "./new-ticket";
import { pagesNeedingPerson, saveOpenPages, unstoredPrint } from "./open-pages";
import { clearNewDraft, clearTicketDrafts, readNewDraft } from "./ticket-drafts";
import type { ExactProject, TicketInput } from "./tickets";

function fakeStore(): DraftStore {
  const data = new Map<string, string>();
  return {
    get length() { return data.size; },
    key: (i) => [...data.keys()][i] ?? null,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => { data.set(k, v); },
    removeItem: (k) => { data.delete(k); },
  };
}

const named = (key: string) => ({ key, id: `p-${key}` });
const BOTH = [named("FERN"), named("TRIP")];

const made: NewTicketForm[] = [];
// A form with text that is stored nowhere is held for the next page.
afterEach(() => { made.splice(0).forEach((form) => form.discard()); });

const open = (store: DraftStore, key = "FERN", projects = BOTH) => {
  const form = new NewTicketForm({ store, userId: "u1", project: projects.find((p) => p.key === key)!, projects });
  form.open(projects.find((p) => p.key === key)!, projects);
  made.push(form);
  return form;
};
const refusing = () => {
  const store = fakeStore();
  const real = store.setItem;
  store.setItem = () => { throw new Error("full"); };
  return Object.assign(store, { allow: () => { store.setItem = real; } });
};
const saved = async () => ({ ok: true as const, ticket: { key: "FERN", number: 7 } });
const failed = async () => ({ ok: false as const, message: "Could not add the ticket. Please try again." });

describe("NewTicketForm", () => {
  it("drops what an epic does not have when it becomes one", () => {
    const form = open(fakeStore());
    form.update({ title: "Sync", showOnToday: true, fields: { parent: 3, size: "SMALL", branch: "x" } });
    form.update({ type: "EPIC" });
    expect(form.getView().draft).toMatchObject({ type: "EPIC", title: "Sync", showOnToday: false });
    expect(form.getView().draft.fields).toEqual({ branch: "x" });
  });

  it("starts another with the same fields, which is no draft until something is typed", async () => {
    const store = fakeStore();
    const form = open(store);
    form.update({ title: "One", description: "Text", type: "CHORE", status: "NEXT", fields: { labels: ["ui"] } });
    expect(await form.create(saved)).toMatchObject({ number: 7 });
    form.again();
    expect(form.getView()).toMatchObject({ busy: false, restored: false, draft: { title: "", description: "", type: "CHORE", status: "NEXT", fields: { labels: ["ui"] } } });
    expect(readNewDraft(store, "u1")).toBeNull();
    form.update({ title: "Two" });
    expect(readNewDraft(store, "u1")).toMatchObject({ title: "Two", fields: { labels: ["ui"] } });
    expect(await form.create(saved)).toMatchObject({ number: 7 });
  });

  it("keeps the draft in the browser and gives it back, for the project it was written for", () => {
    const store = fakeStore();
    open(store).update({ title: "Undo", description: "Text" });
    const again = open(store, "TRIP");
    expect(again.getView()).toMatchObject({ restored: true, draft: { key: "FERN", title: "Undo", description: "Text" } });
  });

  it("moves a draft whose project is gone to this one", () => {
    const store = fakeStore();
    open(store).update({ title: "Undo", fields: { blockedBy: [4], relatesTo: [5], parent: 6, branch: "fix/undo" } });
    // FERN-4 was the blocking ticket; TRIP-4 has nothing to do with it.
    expect(open(store, "TRIP", [named("TRIP")]).getView().draft).toMatchObject({ key: "TRIP", title: "Undo", fields: { branch: "fix/undo" } });
    expect(open(store, "TRIP", [named("TRIP")]).getView().draft.fields).toEqual({ branch: "fix/undo" });
    expect(open(store, "TRIP").getView().draft).toMatchObject({ key: "FERN", fields: { blockedBy: [4] } });
  });

  it("keeps to the project it was written for when that one is deleted and made again, until the person picks another", async () => {
    const store = fakeStore();
    const form = open(store);
    form.update({ title: "Undo", fields: { blockedBy: [4], branch: "x" } });
    const again = { key: "FERN", id: "p-new" };
    const add = vi.fn(async (project: ExactProject) =>
      (project.id === again.id ? { ok: true as const, ticket: { key: "FERN", number: 1 } } : { ok: false as const, message: "That project is no longer there" }));
    expect(await form.create(add)).toBeNull();
    expect(add).toHaveBeenLastCalledWith(named("FERN"), expect.anything());
    expect(form.getView()).toMatchObject({ busy: false, message: "That project is no longer there", draft: { title: "Undo" } });
    form.update({ key: again.key, projectId: again.id });
    expect(form.getView().draft.fields).toEqual({ branch: "x" });
    expect(await form.create(add)).toEqual({ key: "FERN", number: 1 });
  });

  it("goes to the project of the page, without its blocker, when opened after its own was made again", () => {
    const store = fakeStore();
    const form = open(store);
    form.update({ title: "Undo", fields: { blockedBy: [4], branch: "x" } });
    const again = { key: "FERN", id: "p-new" };
    form.open(again, [again]);
    expect(form.getView().draft).toMatchObject({ key: "FERN", projectId: "p-new", title: "Undo", fields: { branch: "x" } });
    expect(form.getView().draft.fields).toEqual({ branch: "x" });
  });

  it("creates one ticket for a double click, and clears the draft only once it is confirmed", async () => {
    const store = fakeStore();
    const form = open(store);
    form.update({ title: "Undo", fields: { branch: "fix/undo" } });
    let answer = () => {};
    const add = vi.fn<(project: ExactProject, input: TicketInput) => ReturnType<typeof saved>>(() => new Promise<Awaited<ReturnType<typeof saved>>>((resolve) => { answer = () => void saved().then(resolve); }));
    const first = form.create(add);
    expect(await form.create(add)).toBeNull();
    expect(readNewDraft(store, "u1")).not.toBeNull();
    form.update({ title: "Typed too late" }); // the form is locked meanwhile
    answer();
    expect(await first).toEqual({ key: "FERN", number: 7 });
    expect(await form.create(add)).toBeNull(); // the page has not moved on yet
    expect(add.mock.calls).toEqual([[named("FERN"), expect.objectContaining({ title: "Undo", branch: "fix/undo", type: "BUG", status: "BACKLOG" })]]);
    expect(readNewDraft(store, "u1")).toBeNull();
    form.open(named("FERN"), BOTH); // shown again later
    expect(form.getView()).toMatchObject({ busy: false, restored: false, draft: { title: "", description: "", fields: {} } });
  });

  it("keeps everything when it fails, and can try again", async () => {
    const store = fakeStore();
    const form = open(store);
    form.update({ title: "Undo" });
    expect(await form.create(failed)).toBeNull();
    expect(form.getView()).toMatchObject({ busy: false, message: "Could not add the ticket. Please try again.", draft: { title: "Undo" } });
    expect(readNewDraft(store, "u1")).toMatchObject({ title: "Undo" });
    expect(await form.create(saved)).toEqual({ key: "FERN", number: 7 });
  });

  it("needs a title", async () => {
    const form = open(fakeStore());
    const add = vi.fn(saved);
    form.update({ title: "  ", description: "Text" });
    expect(await form.create(add)).toBeNull();
    expect(add).not.toHaveBeenCalled();
    expect(form.getView()).toMatchObject({ needsTitle: true });
  });

  it("leaves a draft another tab wrote meanwhile", async () => {
    const store = fakeStore();
    const form = open(store);
    form.update({ title: "Mine" });
    open(store).update({ title: "Another" });
    await form.create(saved);
    expect(readNewDraft(store, "u1")).toMatchObject({ title: "Another" });
  });

  it("shown again, follows what became of the draft in the meantime", () => {
    const store = fakeStore();
    const form = open(store);
    form.update({ title: "Undo" });
    open(store).discard();
    form.open(named("FERN"), BOTH);
    expect(form.getView().draft.title).toBe("");
  });

  it("keeps the text on screen when the browser refuses storage", () => {
    const store = { ...fakeStore(), setItem: () => { throw new Error("full"); } };
    const form = open(store);
    form.update({ title: "Undo" });
    form.open(named("FERN"), BOTH);
    expect(form.getView().draft.title).toBe("Undo");
  });

  it("stays locked when it is hidden and shown again while the ticket is being created", async () => {
    const form = open(fakeStore());
    form.update({ title: "Undo" });
    let answer = () => {};
    const add = vi.fn(() => new Promise<Awaited<ReturnType<typeof saved>>>((resolve) => { answer = () => void saved().then(resolve); }));
    const first = form.create(add);
    form.open(named("FERN"), BOTH);
    expect(await form.create(add)).toBeNull();
    expect(form.getView()).toMatchObject({ busy: true, draft: { title: "Undo" } });
    answer();
    expect(await first).toEqual({ key: "FERN", number: 7 });
    expect(add).toHaveBeenCalledTimes(1);
  });

  it("discards, and puts it back on undo", () => {
    const store = fakeStore();
    const form = open(store);
    form.update({ title: "Undo" });
    const undo = form.discard();
    expect(form.getView()).toMatchObject({ busy: true, draft: { title: "Undo" } }); // until the next page has arrived
    expect(readNewDraft(store, "u1")).toBeNull();
    expect(undo()).toBe(true);
    form.open(named("FERN"), BOTH);
    expect(form.getView().draft.title).toBe("Undo");
  });

  it("shown again blank, takes up a draft written in another project's page and does not write over it", () => {
    const store = fakeStore();
    const one = open(store);
    const two = open(store, "TRIP");
    two.update({ title: "Long draft", description: "Lots" });
    one.open(named("FERN"), BOTH);
    expect(one.getView()).toMatchObject({ restored: true, draft: { key: "TRIP", title: "Long draft" } });
    one.update({ title: "Longer draft" });
    expect(readNewDraft(store, "u1")).toMatchObject({ title: "Longer draft", description: "Lots" });
  });

  it("never writes over a draft from another tab: says this one is not kept, until it can be", () => {
    const store = fakeStore();
    const form = open(store);
    open(store, "TRIP").update({ title: "Other tab" });
    form.update({ title: "Mine" });
    expect(readNewDraft(store, "u1")).toMatchObject({ title: "Other tab" });
    expect(form.getView()).toMatchObject({ unkept: true, draft: { title: "Mine" } });
    form.open(named("FERN"), BOTH); // text that is nowhere else stays on screen
    expect(form.getView().draft.title).toBe("Mine");
    form.update({ title: "" }); // nor does emptying it clear the other one
    expect(readNewDraft(store, "u1")).toMatchObject({ title: "Other tab" });
    clearNewDraft(store, "u1");
    form.update({ title: "Mine" });
    expect(form.getView().unkept).toBe(false);
    expect(readNewDraft(store, "u1")).toMatchObject({ title: "Mine" });
  });

  it("undoing a discard leaves a newer draft alone", () => {
    const store = fakeStore();
    const form = open(store);
    form.update({ title: "Old" });
    const undo = form.discard();
    form.open(named("FERN"), BOTH);
    form.update({ title: "Newer" });
    expect(undo()).toBe(false);
    expect(readNewDraft(store, "u1")).toMatchObject({ title: "Newer" });
    expect(form.getView().draft.title).toBe("Newer");
  });

  it("forgets the blocking ticket when the project changes, as it is in the old one", () => {
    const form = open(fakeStore());
    form.update({ fields: { blockedBy: [3], branch: "x" } });
    form.update({ key: "TRIP", projectId: "p-TRIP" });
    expect(form.getView().draft).toMatchObject({ key: "TRIP", fields: { branch: "x" } });
    expect(form.getView().draft.fields.blockedBy).toBeUndefined();
  });

  it("Keep as draft tries once more to store an unkept draft, and says why it could not", () => {
    const store = refusing();
    const form = open(store);
    form.update({ title: "Mine" });
    expect(form.retryKeep()).toBe(false);
    expect(form.getView()).toMatchObject({ unkept: true, message: expect.stringMatching(/would not store/) });
    store.allow();
    open(store, "TRIP").update({ title: "Other tab" });
    expect(form.retryKeep()).toBe(false);
    expect(form.getView()).toMatchObject({ unkept: true, message: expect.stringMatching(/another draft/) });
    expect(readNewDraft(store, "u1")).toMatchObject({ title: "Other tab" });
    clearNewDraft(store, "u1");
    expect(form.retryKeep()).toBe(true);
    expect(form.getView()).toMatchObject({ unkept: false, message: "" });
    expect(readNewDraft(store, "u1")).toMatchObject({ title: "Mine" });
  });

  it("undoing the discard of an unkept draft puts the text back in the form", () => {
    const store = fakeStore();
    const form = open(store);
    open(store, "TRIP").update({ title: "Other tab" });
    form.update({ title: "Mine" });
    const undo = form.discard();
    expect(form.getView().unkept).toBe(false);
    expect(undo()).toBe(true);
    form.open(named("FERN"), BOTH);
    expect(form.getView()).toMatchObject({ unkept: true, busy: false, draft: { title: "Mine" } });
    expect(readNewDraft(store, "u1")).toMatchObject({ title: "Other tab" });
  });

  it("undoing the discard of an unkept draft leaves what the form holds by then alone", () => {
    const store = refusing();
    const form = open(store);
    form.update({ title: "Old" });
    const undo = form.discard();
    form.open(named("FERN"), BOTH);
    form.update({ title: "Newer" });
    expect(undo()).toBe(false);
    expect(form.getView().draft.title).toBe("Newer");
  });
});

describe("text that is only in a form", () => {
  const listeners = new Set<(e: { preventDefault: () => void }) => void>();
  /** Whether the browser would ask before closing the tab. */
  const warns = () => {
    const preventDefault = vi.fn();
    listeners.forEach((listener) => listener({ preventDefault }));
    return preventDefault.mock.calls.length > 0;
  };
  vi.stubGlobal("window", { addEventListener: (_: string, l: () => void) => listeners.add(l), removeEventListener: (_: string, l: () => void) => listeners.delete(l) });
  const page = (store: DraftStore, key: string, userId = "u1") => {
    const form = openNewTicket({ store, userId, project: named(key), projects: BOTH });
    form.open(named(key), BOTH);
    made.push(form);
    return form;
  };

  it("warns before the tab closes, whatever page is on screen, until it is stored, created or discarded", async () => {
    const store = refusing();
    const form = page(store, "FERN");
    expect(warns()).toBe(false);
    form.update({ title: "Mine" });
    expect(warns()).toBe(true);
    form.discard();
    expect(warns()).toBe(false);
    form.open(named("FERN"), BOTH);
    form.update({ title: "Mine" });
    await form.create(saved);
    expect(warns()).toBe(false);
    form.open(named("FERN"), BOTH);
    form.update({ title: "Mine" });
    store.allow();
    form.retryKeep();
    expect(warns()).toBe(false);
  });

  it("is known to sign-out for as long as it is stored nowhere else", async () => {
    const store = refusing();
    const form = page(store, "FERN");
    form.update({ description: "Text" });
    expect(await saveOpenPages()).toEqual([]);
    expect(pagesNeedingPerson()).toEqual(["New ticket"]);
    const print = unstoredPrint();
    form.update({ title: "Mine" });
    expect(pagesNeedingPerson()).toEqual(["Mine"]);
    expect(unstoredPrint()).not.toBe(print);
    store.allow();
    form.retryKeep();
    expect([pagesNeedingPerson(), unstoredPrint()]).toEqual([[], ""]);
  });

  it("is found again by the next New ticket page of that person, as Next may have dropped the one it was in", async () => {
    const store = refusing();
    page(store, "FERN").update({ title: "Mine" });
    expect(page(store, "FERN", "u2").getView().draft.title).toBe("");
    const next = page(store, "TRIP");
    expect(next.getView().draft).toMatchObject({ key: "FERN", title: "Mine" });
    await next.create(saved);
    next.open(named("TRIP"), BOTH);
    expect(next.getView().draft).toMatchObject({ key: "TRIP", title: "" });
  });

  it("is not handed to another page while it is being created", () => {
    const form = page(refusing(), "FERN");
    form.update({ title: "Mine" });
    void form.create(saved);
    expect(openNewTicket({ store: fakeStore(), userId: "u1", project: named("TRIP"), projects: [named("TRIP")] })).not.toBe(form);
  });

  // Last: signing out stops drafts being written for good.
  it("does not hold up the tab once the person has signed out", () => {
    const form = page(refusing(), "FERN");
    form.update({ title: "Mine" });
    expect(warns()).toBe(true);
    clearTicketDrafts(fakeStore());
    expect(warns()).toBe(false);
  });
});
