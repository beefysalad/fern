import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pagesNeedingPerson, saveOpenPages, unstoredPrint } from "./open-pages";
import { forgetTicket, takeOver } from "@/components/fern/hooks/ticket-texts";
import type { DraftStore } from "./page-drafts";
import type { TextSaveReply } from "./text-saver";
import { findCopies, writeCopy, type TextCopy } from "./ticket-drafts";
import { addTemplate, openTicketEditor, type EditorOptions, type TicketTexts } from "./ticket-editor";
import { TEMPLATES, type TicketCard } from "./tickets";

function fakeStore(): DraftStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    get length() { return data.size; },
    key: (i) => [...data.keys()][i] ?? null,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => { data.set(k, v); },
    removeItem: (k) => { data.delete(k); },
  };
}

/** The ticket as a server would hold it, with the same rules for saving over a newer text. */
function fakeServer(start: Partial<TicketTexts> = {}) {
  const ticket: TicketTexts = { title: "Undo gets stuck", leftOff: "", description: "Intro", revision: 3, ...start };
  const state = { ticket, online: true, gone: false };
  const guard = () => { if (!state.online) throw new Error("offline"); };
  const saveDescription = vi.fn(async (text: string, base: number): Promise<TextSaveReply<number>> => {
    guard();
    if (state.gone) return { ok: false, rejected: "missing" };
    if (base !== ticket.revision) return { ok: false, latest: { text: ticket.description, base: ticket.revision } };
    ticket.description = text;
    return { ok: true, base: ++ticket.revision };
  });
  const saveShortText = vi.fn(async (field: "title" | "leftOff", text: string, previous: string): Promise<TextSaveReply<string>> => {
    guard();
    if (state.gone) return { ok: false, rejected: "missing" };
    if (previous !== ticket[field]) return { ok: false, latest: { text: ticket[field], base: ticket[field] } };
    ticket[field] = text.trim();
    return { ok: true, base: ticket[field] };
  });
  return Object.assign(state, { saveDescription, saveShortText });
}

let ids = 0;
const opened: { editor: ReturnType<typeof openTicketEditor>; server: { online: boolean } }[] = [];

function setup(server = fakeServer(), store = fakeStore(), id = `t${++ids}`) {
  const options: EditorOptions = {
    store, userId: "u1", ticketId: id, projectKey: "FERN", name: "FERN-12", ticket: { ...server.ticket },
    // As the hook does it.
    startDescription: (stored, on) => takeOver("u1", { id, key: "FERN" } as TicketCard, "description", { ...stored, ...on, save: server.saveDescription }),
    startShortText: (field, stored, on) =>
      takeOver("u1", { id, key: "FERN" } as TicketCard, field, { ...stored, ...on, save: (text, base) => server.saveShortText(field, text, base) }),
  };
  const editor = openTicketEditor(options);
  editor.show();
  opened.push({ editor, server });
  const copies = () => findCopies(store, "u1", id, "nobody").map((c) => c.copy);
  return { server, store, id, options, editor, copies, view: () => editor.getView() };
}

const leftCopy = (store: DraftStore, id: string, copy: Partial<TextCopy>, tabId = "old") =>
  writeCopy(store, "u1", id, tabId, { field: "description", projectKey: "FERN", text: "Typed before", baseText: "Intro", baseRevision: 3, at: Date.now(), ...copy });

const after = (ms: number) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => { vi.useFakeTimers(); });
afterEach(async () => {
  // Unsaved text outlives a page on purpose, so each test settles its own.
  for (const { editor, server } of opened.splice(0)) {
    server.online = true;
    editor.leave();
    await after(60_000);
    editor.description.resolve("latest");
    editor.title.resolve("latest");
  }
  expect([await saveOpenPages(), pagesNeedingPerson()]).toEqual([[], []]);
  vi.useRealTimers();
});

describe("typing and saving", () => {
  it("writes the browser copy on every edit, and clears it only once the server has that text", async () => {
    const { editor, copies, server } = setup();
    editor.description.edit("Intro m");
    expect(copies()).toMatchObject([{ field: "description", text: "Intro m", baseText: "Intro", baseRevision: 3 }]);
    editor.description.edit("Intro more");
    expect(copies()).toMatchObject([{ text: "Intro more" }]);
    server.online = false;
    await after(800);
    expect(copies()).toMatchObject([{ text: "Intro more" }]);
    expect(editor.getView()).toMatchObject({ status: "retrying", unsaved: true });
    server.online = true;
    await after(2000);
    expect(server.ticket.description).toBe("Intro more");
    expect(copies()).toEqual([]);
    expect(editor.getView()).toMatchObject({ status: "saved", unsaved: false });
  });

  it("keeps the copy of text typed while a save runs, now over the revision that save made", async () => {
    const { editor, copies, server } = setup();
    let answer = () => {};
    server.saveDescription.mockImplementationOnce(() => new Promise((resolve) => {
      answer = () => { Object.assign(server.ticket, { description: "one", revision: 4 }); resolve({ ok: true, base: 4 }); };
    }));
    editor.description.edit("one");
    await after(800);
    editor.description.edit("one two");
    server.online = false;
    answer();
    await after(0);
    expect(copies()).toMatchObject([{ text: "one two", baseText: "one", baseRevision: 4 }]);
  });

  it("says text is not saved yet from the first keystroke", () => {
    const { editor, view } = setup();
    editor.leftOff.edit("x");
    expect(view()).toMatchObject({ status: "saving", unsaved: true });
  });

  it("saves the three texts by themselves", async () => {
    const { editor, server } = setup();
    editor.title.edit("New title");
    editor.leftOff.edit("Look at the reducer ");
    editor.description.edit("Body");
    await after(800);
    expect(server.ticket).toEqual({ title: "New title", leftOff: "Look at the reducer", description: "Body", revision: 4 });
    // The space typed last stays on screen, and the next save is not mistaken for a conflict.
    expect(editor.leftOff.view.text).toBe("Look at the reducer ");
    editor.leftOff.edit("Look at the reducer first");
    await after(800);
    expect(server.ticket.leftOff).toBe("Look at the reducer first");
  });

  it("says why text over the limit is not saved, and keeps the copy", async () => {
    const { editor, server, copies } = setup();
    server.saveDescription.mockResolvedValueOnce({ ok: false, rejected: "invalid" });
    editor.description.edit("a".repeat(20_001));
    await after(800);
    expect(editor.description.view).toMatchObject({ status: "invalid", unsaved: true, message: "A description is at most 20000 characters" });
    expect(copies()).toHaveLength(1);
    editor.description.edit("short");
    await after(800);
    expect(editor.description.view).toMatchObject({ status: "saved", message: null });
  });
});

describe("a change made elsewhere", () => {
  it("shows it while nothing is being typed", () => {
    const { editor, server } = setup();
    editor.sync({ ...server.ticket, description: "From Claude", revision: 4, leftOff: "Step 2" });
    expect(editor.getView()).toMatchObject({ description: { text: "From Claude" }, leftOff: { text: "Step 2" } });
  });

  it("never replaces unsaved text with the ticket that was read, and never goes back to an older one", async () => {
    const { editor, server } = setup();
    editor.description.edit("Mine");
    editor.sync({ ...server.ticket, description: "From Claude", revision: 4 });
    expect(editor.description.view.text).toBe("Mine");
    await after(800); // saved as revision 4
    editor.sync({ ...server.ticket, description: "Intro", revision: 3 });
    expect(editor.description.view.text).toBe("Mine");
  });

  it("merges ticks into the text being typed without asking", async () => {
    const { editor, server, copies } = setup(fakeServer({ description: "- [ ] one\n- [ ] two" }));
    Object.assign(server.ticket, { description: "- [x] one\n- [ ] two", revision: 4 });
    editor.description.edit("- [ ] one\n- [ ] two\n\nMore");
    await after(800);
    expect(server.ticket).toMatchObject({ description: "- [x] one\n- [ ] two\n\nMore", revision: 5 });
    expect(editor.description.view).toMatchObject({ text: "- [x] one\n- [ ] two\n\nMore", status: "saved", latest: null });
    expect(copies()).toEqual([]);
  });

  it("asks when both changed the words, and 'mine' saves over it", async () => {
    const { editor, server, copies } = setup();
    Object.assign(server.ticket, { description: "Theirs", revision: 4 });
    editor.description.edit("Mine");
    await after(800);
    expect(editor.getView()).toMatchObject({ status: "conflict", unsaved: true, description: { text: "Mine", latest: "Theirs" } });
    expect(server.ticket.description).toBe("Theirs");
    expect(copies()).toMatchObject([{ text: "Mine" }]);
    editor.description.resolve("mine");
    expect(copies()).toMatchObject([{ text: "Mine", baseText: "Theirs", baseRevision: 4 }]);
    await after(0);
    expect(server.ticket.description).toBe("Mine");
    expect(copies()).toEqual([]);
  });

  it("'latest' shows the newer text and drops the copy, and typing goes on from it", async () => {
    const { editor, server, copies } = setup();
    Object.assign(server.ticket, { description: "Theirs", revision: 4 });
    editor.description.edit("Mine");
    await after(800);
    editor.description.resolve("latest");
    expect(editor.description.view).toMatchObject({ text: "Theirs", status: "saved", latest: null, unsaved: false });
    expect(copies()).toEqual([]);
    editor.description.edit("Theirs and mine");
    await after(800);
    expect(server.ticket).toMatchObject({ description: "Theirs and mine", revision: 5 });
  });
});

describe("the title", () => {
  it("is not saved empty: it says so, and the old one comes back on blur", async () => {
    const { editor, server } = setup();
    editor.title.edit("Undo");
    editor.title.edit(" ");
    expect(editor.title.view).toMatchObject({ text: " ", blank: true });
    await after(800);
    expect(server.ticket.title).toBe("Undo gets stuck");
    editor.blur();
    expect(editor.title.view).toMatchObject({ text: "Undo gets stuck", blank: false, unsaved: false });
  });

  it("leaves nothing unsaved when it was only emptied", async () => {
    const { editor, server, copies } = setup();
    editor.title.edit("");
    await after(800);
    expect(server.saveShortText).not.toHaveBeenCalled();
    expect(editor.getView().unsaved).toBe(false);
    expect(copies()).toEqual([]);
  });
});

describe("leaving and coming back", () => {
  it("sends what is waiting at once, and stays known to sign-out only while something is unsaved", async () => {
    const { editor, server } = setup();
    server.online = false;
    editor.description.edit("Mine");
    editor.leave();
    await after(0);
    expect(server.saveDescription).toHaveBeenCalledTimes(1);
    expect(await saveOpenPages()).toEqual(["Undo gets stuck"]);
    server.online = true;
    await after(30_000);
    expect(server.ticket.description).toBe("Mine");
    server.saveDescription.mockClear();
    expect(await saveOpenPages()).toEqual([]);
    expect(server.saveDescription).not.toHaveBeenCalled();
  });

  it("takes over the editor that is still saving instead of starting a second one", async () => {
    const { editor, server, options } = setup();
    server.online = false;
    editor.description.edit("Mine");
    editor.leave();
    await after(0);
    // What a new read gives: the server's text, not knowing about "Mine".
    const again = openTicketEditor({ ...options, ticket: { ...server.ticket } });
    expect(again).toBe(editor);
    again.show();
    expect(again.getView()).toMatchObject({ unsaved: true, offers: [], description: { text: "Mine" } });
    server.online = true;
    await after(30_000);
    again.leave();
    expect(openTicketEditor(options)).not.toBe(editor);
  });

  it("shows a conflict that came up after leaving to the person who comes back", async () => {
    const { editor, server, options } = setup();
    Object.assign(server.ticket, { description: "Theirs", revision: 4 });
    editor.description.edit("Mine");
    editor.leave();
    await after(0);
    expect(pagesNeedingPerson()).toEqual(["Undo gets stuck"]);
    const again = openTicketEditor(options);
    again.show();
    expect(again.description.view).toMatchObject({ text: "Mine", latest: "Theirs", status: "conflict" });
    again.description.resolve("latest");
    again.leave();
    expect(pagesNeedingPerson()).toEqual([]);
  });

  it("keeps text of a ticket that was deleted, and sends it when the ticket is back", async () => {
    const { editor, server, copies } = setup();
    server.gone = true;
    editor.description.edit("Mine");
    await after(800);
    expect(editor.getView()).toMatchObject({ status: "missing", unsaved: true, description: { text: "Mine" } });
    expect(copies()).toHaveLength(1);
    server.gone = false;
    editor.resend();
    await after(0);
    expect(server.ticket.description).toBe("Mine");
    expect(copies()).toEqual([]);
  });
});

describe("a ticket deleted here and brought back", () => {
  it("sends the text that was still unsaved after all", async () => {
    const { editor, server, options, id } = setup();
    server.online = false;
    editor.description.edit("Mine");
    editor.leave();
    await after(0);
    forgetTicket(id); // what a confirmed delete does
    server.online = true;
    const again = openTicketEditor(options);
    again.show();
    expect(again.description.view).toMatchObject({ text: "Mine", unsaved: true });
    await after(0);
    expect(server.ticket.description).toBe("Mine");
  });

  it("goes on saving in a page that was only hidden meanwhile", async () => {
    const { editor, server, id } = setup();
    editor.leave();
    await after(0);
    forgetTicket(id);
    editor.show();
    editor.description.edit("Typed later");
    await after(800);
    expect(server.ticket.description).toBe("Typed later");
  });
});

describe("text left in the browser", () => {
  it("is offered, and saved over the same version when taken", async () => {
    const store = fakeStore();
    const id = "left1";
    leftCopy(store, id, {});
    const { editor, server, copies, view } = setup(fakeServer(), store, id);
    expect(view()).toMatchObject({ offers: [{ copy: { text: "Typed before" } }], description: { text: "Intro" } });
    server.online = false;
    expect(await editor.bringBack(view().offers[0])).toBe(true);
    expect(view()).toMatchObject({ offers: [], description: { text: "Typed before" } });
    // The old copy stays until the server has the text.
    expect(copies()).toHaveLength(2);
    server.online = true;
    await after(2000);
    expect(server.ticket).toMatchObject({ description: "Typed before", revision: 4 });
    expect(copies()).toEqual([]);
  });

  it("is not offered again once it is on screen, also after typing on, while the save cannot get through", async () => {
    const store = fakeStore();
    const id = "left8";
    leftCopy(store, id, {});
    const { editor, server, view, copies } = setup(fakeServer(), store, id);
    server.online = false;
    await editor.bringBack(view().offers[0]);
    editor.leave();
    editor.show();
    expect(view().offers).toEqual([]);
    editor.description.edit("Typed before, and more");
    editor.leave();
    editor.show();
    expect(view().offers).toEqual([]);
    leftCopy(store, id, { text: "Typed before, and more" }, "third"); // the same text from yet another tab
    editor.leave();
    editor.show();
    expect(view().offers).toEqual([]);
    server.online = true;
    await after(30_000);
    expect(server.ticket.description).toBe("Typed before, and more");
    expect(copies()).toEqual([]);
  });

  it("asks when it was typed over an older version", async () => {
    const store = fakeStore();
    const id = "left2";
    leftCopy(store, id, {});
    const { editor, server, view } = setup(fakeServer({ description: "Theirs", revision: 5 }), store, id);
    await editor.bringBack(view().offers[0]);
    await after(0);
    expect(view()).toMatchObject({ status: "conflict", description: { text: "Typed before", latest: "Theirs" } });
    expect(server.ticket.description).toBe("Theirs");
    editor.description.resolve("mine");
    await after(0);
    expect(server.ticket).toMatchObject({ description: "Typed before", revision: 6 });
  });

  it("merges ticks made since", async () => {
    const store = fakeStore();
    const id = "left3";
    leftCopy(store, id, { text: "- [ ] one\n\nMore", baseText: "- [ ] one" });
    const { editor, server, view } = setup(fakeServer({ description: "- [x] one", revision: 4 }), store, id);
    await editor.bringBack(view().offers[0]);
    await after(0);
    expect(server.ticket.description).toBe("- [x] one\n\nMore");
  });

  it("asks for a title typed over another title", async () => {
    const store = fakeStore();
    const id = "left4";
    leftCopy(store, id, { field: "title", text: "Mine", baseText: "Older", baseRevision: null });
    const { editor, view } = setup(fakeServer(), store, id);
    await editor.bringBack(view().offers[0]);
    await after(0);
    expect(view().title).toMatchObject({ text: "Mine", latest: "Undo gets stuck" });
  });

  it("is not taken while the text on screen cannot be saved", async () => {
    const store = fakeStore();
    const id = "left5";
    leftCopy(store, id, {});
    const { editor, server, view, copies } = setup(fakeServer(), store, id);
    server.online = false;
    editor.description.edit("Typed now");
    expect(await editor.bringBack(view().offers[0])).toBe(false);
    expect(view()).toMatchObject({ description: { text: "Typed now" }, offers: [{ copy: { text: "Typed before" } }] });
    expect(copies()).toHaveLength(2);
  });

  it("goes when the person discards it", () => {
    const store = fakeStore();
    const id = "left6";
    leftCopy(store, id, {});
    const { editor, view, copies } = setup(fakeServer(), store, id);
    editor.discard(view().offers[0]);
    expect(view().offers).toEqual([]);
    expect(copies()).toEqual([]);
  });

  it("is not offered when it is what the ticket says, and goes once the server confirms it", async () => {
    const store = fakeStore();
    const id = "left7";
    leftCopy(store, id, { text: "Intro", baseText: "Before", baseRevision: 2 });
    const { view, copies } = setup(fakeServer(), store, id);
    expect(view().offers).toEqual([]);
    expect(copies().map((c) => c.baseText)).toContain("Before");
    await after(0);
    expect(copies()).toEqual([]);
  });
});

describe("text the other tab typed on after it was offered here", () => {
  const offered = (id: string) => {
    const store = fakeStore();
    leftCopy(store, id, {});
    const page = setup(fakeServer(), store, id);
    expect(page.view().offers).toMatchObject([{ copy: { text: "Typed before" } }]);
    return { ...page, typeOn: () => leftCopy(store, id, { text: "Typed before, and later" }) };
  };
  const newer = [{ tabId: "old", copy: { text: "Typed before, and later" } }];

  it("is offered instead when the earlier text is discarded", () => {
    const { editor, view, copies, typeOn } = offered("on1");
    typeOn();
    editor.discard(view().offers[0]);
    expect(copies()).toMatchObject([{ text: "Typed before, and later" }]);
    expect(view().offers).toMatchObject(newer);
    editor.discard(view().offers[0]);
    expect([view().offers, copies()]).toEqual([[], []]);
  });

  it("is offered once the earlier text, brought back here, is saved", async () => {
    const { editor, view, copies, typeOn, server } = offered("on2");
    server.online = false;
    await editor.bringBack(view().offers[0]);
    typeOn();
    server.online = true;
    await after(2000);
    expect(server.ticket.description).toBe("Typed before");
    expect(copies()).toMatchObject([{ text: "Typed before, and later" }]);
    expect(view()).toMatchObject({ unsaved: false, offers: newer });
  });

  it("is still discarded when only the time of the copy changed, as a retry does", () => {
    const { store, id, editor, view, copies } = offered("on3");
    leftCopy(store, id, { at: Date.now() + 5 });
    editor.discard(view().offers[0]);
    expect([view().offers, copies()]).toEqual([[], []]);
  });
});

describe("unsaved text the browser would not store", () => {
  const listeners = new Set<(e: { preventDefault: () => void }) => void>();
  beforeEach(() => {
    vi.stubGlobal("window", { addEventListener: (_: string, l: () => void) => listeners.add(l), removeEventListener: (_: string, l: () => void) => listeners.delete(l) });
  });
  afterEach(() => { vi.unstubAllGlobals(); });
  const warns = () => {
    const preventDefault = vi.fn();
    listeners.forEach((listener) => listener({ preventDefault }));
    return preventDefault.mock.calls.length > 0;
  };
  const full = () => {
    const store = fakeStore();
    const real = store.setItem;
    store.setItem = () => { throw new Error("full"); };
    const page = setup(fakeServer(), store);
    page.server.online = false;
    return { ...page, free: () => { store.setItem = real; } };
  };

  it("still asks before the tab closes after leaving the ticket, until it is saved", async () => {
    const { editor, server } = full();
    editor.description.edit("Mine");
    editor.leave();
    await after(800);
    expect(warns()).toBe(true);
    server.online = true;
    await after(30_000);
    expect(server.ticket.description).toBe("Mine");
    expect(warns()).toBe(false);
  });

  it("stops asking once a later try stores it", async () => {
    const { editor, copies, free } = full();
    editor.description.edit("Mine");
    editor.leave();
    await after(800);
    expect(warns()).toBe(true);
    free();
    await after(30_000);
    expect(copies()).toMatchObject([{ text: "Mine" }]);
    expect(warns()).toBe(false);
  });

  it("does not ask when the browser holds the text, or its ticket was deleted", async () => {
    const kept = setup();
    kept.server.online = false;
    kept.editor.description.edit("Mine");
    kept.editor.leave();
    await after(800);
    expect(warns()).toBe(false);
    const { editor, id } = full();
    editor.description.edit("Mine");
    forgetTicket(id);
    expect(warns()).toBe(false);
  });

  it("is part of what sign-out compares, and changes as you type", async () => {
    const { editor, server } = full();
    expect(unstoredPrint()).toBe("");
    editor.description.edit("Mine");
    const print = unstoredPrint();
    expect(print).toContain("Mine");
    editor.description.edit("Mine too");
    expect(unstoredPrint()).not.toBe(print);
    server.online = true;
    await after(30_000);
    expect(unstoredPrint()).toBe("");
  });
});

describe("addTemplate", () => {
  it("fills an empty description and goes below one that is not", () => {
    expect(addTemplate("", "BUG")).toBe(TEMPLATES.BUG);
    expect(addTemplate(" \n", "IDEA")).toBe(TEMPLATES.IDEA);
    expect(addTemplate("Mine", "CHORE")).toBe("Mine\n\n" + TEMPLATES.CHORE);
    expect(addTemplate("Mine\n", "CHORE")).toBe("Mine\n\n" + TEMPLATES.CHORE);
    expect(addTemplate("Mine\n\n", "CHORE")).toBe("Mine\n\n" + TEMPLATES.CHORE);
  });
});
