import { describe, expect, it, vi } from "vitest";
import type { DraftStore } from "./page-drafts";
import { NewTicketForm } from "./new-ticket";
import { clearNewDraft, readNewDraft } from "./ticket-drafts";
import type { TicketInput } from "./tickets";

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

const open = (store: DraftStore, key = "FERN", keys = ["FERN", "TRIP"]) => {
  const form = new NewTicketForm({ store, userId: "u1", key, keys });
  form.open();
  return form;
};
const saved = async () => ({ ok: true as const, ticket: { key: "FERN", number: 7 } });
const failed = async () => ({ ok: false as const, message: "Could not add the ticket. Please try again." });

describe("NewTicketForm", () => {
  it("keeps the draft in the browser and gives it back, for the project it was written for", () => {
    const store = fakeStore();
    open(store).update({ title: "Undo", description: "Text" });
    const again = open(store, "TRIP");
    expect(again.getView()).toMatchObject({ restored: true, draft: { key: "FERN", title: "Undo", description: "Text" } });
  });

  it("moves a draft whose project is gone to this one", () => {
    const store = fakeStore();
    open(store).update({ title: "Undo" });
    expect(open(store, "TRIP", ["TRIP"]).getView().draft).toMatchObject({ key: "TRIP", title: "Undo" });
  });

  it("creates one ticket for a double click, and clears the draft only once it is confirmed", async () => {
    const store = fakeStore();
    const form = open(store);
    form.update({ title: "Undo", fields: { branch: "fix/undo" } });
    let answer = () => {};
    const add = vi.fn<(key: string, input: TicketInput) => ReturnType<typeof saved>>(() => new Promise<Awaited<ReturnType<typeof saved>>>((resolve) => { answer = () => void saved().then(resolve); }));
    const first = form.create(add);
    expect(await form.create(add)).toBeNull();
    expect(readNewDraft(store, "u1")).not.toBeNull();
    form.update({ title: "Typed too late" }); // the form is locked meanwhile
    answer();
    expect(await first).toEqual({ key: "FERN", number: 7 });
    expect(await form.create(add)).toBeNull(); // the page has not moved on yet
    expect(add.mock.calls).toEqual([["FERN", expect.objectContaining({ title: "Undo", branch: "fix/undo", type: "BUG", status: "BACKLOG" })]]);
    expect(readNewDraft(store, "u1")).toBeNull();
    form.open(); // shown again later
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
    form.open();
    expect(form.getView().draft.title).toBe("");
  });

  it("keeps the text on screen when the browser refuses storage", () => {
    const store = { ...fakeStore(), setItem: () => { throw new Error("full"); } };
    const form = open(store);
    form.update({ title: "Undo" });
    form.open();
    expect(form.getView().draft.title).toBe("Undo");
  });

  it("stays locked when it is hidden and shown again while the ticket is being created", async () => {
    const form = open(fakeStore());
    form.update({ title: "Undo" });
    let answer = () => {};
    const add = vi.fn(() => new Promise<Awaited<ReturnType<typeof saved>>>((resolve) => { answer = () => void saved().then(resolve); }));
    const first = form.create(add);
    form.open();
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
    form.open();
    expect(form.getView().draft.title).toBe("Undo");
  });

  it("shown again blank, takes up a draft written in another project's page and does not write over it", () => {
    const store = fakeStore();
    const one = open(store);
    const two = open(store, "TRIP");
    two.update({ title: "Long draft", description: "Lots" });
    one.open();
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
    form.open(); // text that is nowhere else stays on screen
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
    form.open();
    form.update({ title: "Newer" });
    expect(undo()).toBe(false);
    expect(readNewDraft(store, "u1")).toMatchObject({ title: "Newer" });
    expect(form.getView().draft.title).toBe("Newer");
  });

  it("forgets the blocking ticket when the project changes, as it is in the old one", () => {
    const form = open(fakeStore());
    form.update({ fields: { blockedBy: 3, branch: "x" } });
    form.update({ key: "TRIP" });
    expect(form.getView().draft).toMatchObject({ key: "TRIP", fields: { branch: "x" } });
    expect(form.getView().draft.fields.blockedBy).toBeUndefined();
  });
});
