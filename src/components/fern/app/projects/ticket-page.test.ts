/* eslint-disable @typescript-eslint/no-explicit-any -- The page is a stand-in, as there is no DOM library here. */
// The real page, mounted and hidden the way Next does it, over a server with delays: for what only shows in that order of events.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { drawn } from "./fake-dom";

const shared = vi.hoisted(() => ({ session: { data: { user: { id: "u1" } } }, projects: [] as unknown[], toast: vi.fn(), router: { push: vi.fn(), replace: vi.fn() } }));
vi.mock("@/app/actions/tickets", () => ({
  fetchTickets: vi.fn(async () => ({ ok: true, tickets: [] })), fetchTicket: vi.fn(), addTicket: vi.fn(), relocateTicket: vi.fn(), editTicket: vi.fn(),
  saveTicketDescription: vi.fn(), saveTicketShortText: vi.fn(), removeTicket: vi.fn(), bringBackTicket: vi.fn(), addNote: vi.fn(), editNote: vi.fn(), removeNote: vi.fn(), undoTickets: vi.fn(),
}));
vi.mock("@/lib/auth-client", () => ({ authClient: { useSession: () => shared.session } }));
vi.mock("@/components/fern/store", () => { const context = { toast: shared.toast }; return { useFern: () => context }; });
vi.mock("@/components/fern/hooks/projects", () => ({ useProjects: () => ({ projects: shared.projects }) }));
vi.mock("@/components/fern/hooks/pages", () => ({ usePageTree: () => ({ rows: [] }) }));
vi.mock("@/components/fern/fields", async () => {
  const { createElement: draw } = await import("react");
  return { Choice: (props: object) => draw("b", { ...props, className: "choice" }), DateChoice: () => null };
});
vi.mock("./pick-list", async () => { const { createElement: draw } = await import("react"); return { PickList: (props: object) => draw("b", { ...props, className: "pick" }) }; });
vi.mock("@/components/ui/popover", async () => {
  const { createElement: draw } = await import("react");
  return { Popover: ({ children }: any) => children, PopoverTrigger: (props: object) => draw("button", props), PopoverContent: ({ children }: any) => draw("div", null, children) };
});
vi.mock("next/navigation", () => ({ useRouter: () => shared.router }));
vi.mock("next/link", () => ({ default: () => null }));
vi.mock("./today-tickets", async () => { const { createElement: draw } = await import("react"); return { ShowOnToday: () => draw("i", { className: "today" }) }; });

import { Activity, createElement, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import * as actions from "@/app/actions/tickets";
import { pagesNeedingPerson, saveOpenPages, unstoredPrint } from "@/lib/fern/open-pages";
import { NewTicketPage } from "./new-ticket-page";
import { TicketPage } from "./ticket-page";

const server = vi.mocked(actions) as any;
const { toast } = shared;
const realImmediate = setImmediate;
/** React draws on the real clock's next turns, so time goes by in small steps with a few turns between them. */
async function wait(ms: number) {
  for (let left = ms; left > 0; left -= 5) {
    await vi.advanceTimersByTimeAsync(Math.min(5, left));
    for (let turn = 0; turn < 3; turn++) await new Promise((resolve) => realImmediate(resolve));
  }
}
let numbers = 0;

async function openPage(over: Record<string, unknown> = {}) {
  const number = ++numbers;
  const ticket: any = {
    id: `page${number}`, key: "FERN", number, title: "Old title", status: "NEXT", type: "BUG", leftOff: "", description: "", revision: 1, page: null, updatedAt: "2026-12-24T00:00:00.000Z", notes: [], history: [], blocks: [], subTickets: [],
    labels: [], blockedBy: [], relatesTo: [], parent: null, showOnToday: false, steps: null, waitsOn: [], noteCount: 0, wontDo: false, color: null, createdAt: "2026-12-24T00:00:00.000Z", ...over,
  };
  const delay = { fetch: 20, save: 60 };
  server.fetchTicket.mockImplementation(async () => { await new Promise((r) => setTimeout(r, delay.fetch)); return { ok: true, ticket: { ...ticket } }; });
  server.saveTicketShortText.mockImplementation(async (_ref: unknown, { field, text, previous }: any) => {
    await new Promise((r) => setTimeout(r, delay.save));
    if (text.trim() !== ticket[field] && previous !== ticket[field]) return { ok: false, latest: { ...ticket } };
    ticket[field] = text.trim();
    return { ok: true, ticket: { ...ticket } };
  });
  const box: any = document.createElement("div");
  const root = createRoot(box);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const draw = (mode: "visible" | "hidden") =>
    root.render(createElement(QueryClientProvider, { client } as { client: QueryClient; children: ReactNode }, createElement(Activity, { mode } as { mode: "visible" | "hidden"; children: ReactNode }, createElement(TicketPage, { projectKey: "FERN", number }))));
  draw("visible");
  await wait(200);
  const find = (is: (tag: string, props: any) => boolean): any => drawn(box).findLast(({ tag, props }) => is(tag, props))?.props;
  const text = (which: "title" | "left") => find((tag, p) => tag === "TEXTAREA" && (which === "title" ? p["aria-label"] === "Title" : /-left$/.test(p.id ?? "")));
  return {
    ticket, delay, draw, find, client, box,
    value: (which: "title" | "left") => text(which).value as string,
    type: (which: "title" | "left", value: string) => text(which).onChange({ target: { value } }),
    close: () => root.unmount(),
  };
}

let page: Awaited<ReturnType<typeof openPage>>;
beforeEach(() => { server.editTicket.mockReset(); vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] }); toast.mockClear(); shared.router.push.mockClear(); });
afterEach(async () => { page.close(); await wait(5000); vi.useRealTimers(); });

describe("a title or left off that was just saved", () => {
  it("keeps the space typed last, so the next word is not glued on", async () => {
    page = await openPage();
    page.type("left", "Look at the ");
    await wait(1500);
    expect(page.ticket.leftOff).toBe("Look at the");
    expect(page.value("left")).toBe("Look at the ");
  });

  it("is still there when you leave at once and come back after the save, and typing on is no conflict", async () => {
    page = await openPage();
    page.type("title", "New title");
    await wait(5);
    page.draw("hidden");
    await wait(300);
    expect(page.ticket.title).toBe("New title");
    page.delay.fetch = 400;
    page.draw("visible");
    await wait(100);
    expect(page.value("title")).toBe("New title");
    page.type("title", "New title!");
    await wait(2000);
    expect([page.value("title"), page.ticket.title]).toEqual(["New title!", "New title!"]);
  });

  it("does not flip back when you return while it is being saved", async () => {
    page = await openPage();
    Object.assign(page.delay, { save: 300, fetch: 400 });
    page.type("title", "New title");
    await wait(5);
    page.draw("hidden");
    await wait(50);
    page.draw("visible");
    await wait(50);
    expect(page.value("title")).toBe("New title");
    await wait(350);
    expect(page.value("title")).toBe("New title");
    await wait(1000);
    expect(page.value("title")).toBe("New title");
  });

  it("still gives way to a change made elsewhere afterwards, even back to the old text", async () => {
    page = await openPage();
    page.type("title", "New title");
    await wait(1500);
    page.ticket.title = "Old title";
    void page.client.refetchQueries();
    await wait(200);
    expect(page.value("title")).toBe("Old title");
  });
});

describe("a ticket whose code now belongs to a new one", () => {
  const replaced = async () => {
    server.saveTicketShortText.mockImplementation(async () => ({ ok: false, rejected: "missing" }));
    server.fetchTicket.mockImplementation(async () => ({ ok: true, ticket: { ...page.ticket, id: "new", title: "The new one" } }));
  };
  const alerts = () => drawn(page.box).filter(({ props }) => props.role === "alert").length;

  it("keeps what was typed on screen and says why it cannot be saved, until nothing is unsaved", async () => {
    page = await openPage();
    await replaced();
    page.type("left", "Typed for the old one");
    await wait(2500);
    expect(server.saveTicketShortText.mock.lastCall[0]).toEqual({ key: "FERN", number: page.ticket.number, id: page.ticket.id });
    expect([page.value("title"), page.value("left"), alerts()]).toEqual(["Old title", "Typed for the old one", 1]);
    server.saveTicketShortText.mockImplementation(async () => ({ ok: true, ticket: { ...page.ticket, leftOff: "Typed again" } }));
    page.type("left", "Typed again");
    await wait(2500);
    expect([page.value("title"), page.value("left"), alerts()]).toEqual(["The new one", "", 0]);
  });

  it("shows the new one when nothing was typed", async () => {
    page = await openPage();
    // First read as deleted, before the new one is there.
    server.fetchTicket.mockImplementation(async () => ({ ok: false, rejected: "missing" }));
    void page.client.refetchQueries();
    await wait(200);
    await replaced();
    void page.client.refetchQueries();
    await wait(200);
    expect(page.value("title")).toBe("The new one");
  });
});

describe("the details panel", () => {
  const rows = () => drawn(page.box).filter(({ tag, props }) => tag === "LABEL" && /-l$/.test(props.id ?? "")).map(({ props }) => props.children);
  const row = (label: string) => page.find((_tag, p) => p.label === label);
  const ALL = ["Status", "Type", "Priority", "Size", "Epic or parent", "Labels", "Start date", "Due date", "Version", "Environment", "Branch", "Pull request", "GitHub issue", "Fern page"];

  it("shows every field, also the empty ones, and Other link only when it is set", async () => {
    page = await openPage();
    expect(rows()).toEqual(ALL);
    expect(drawn(page.box).filter(({ props }) => props.className === "today")).toHaveLength(1);
    page.close();
    page = await openPage({ linkUrl: "https://fern.test" });
    expect(rows()).toEqual([...ALL, "Other link"]);
  });

  it("leaves out what an epic does not have, and shows its color", async () => {
    page = await openPage({ type: "EPIC", color: "#0f7b6c" });
    expect(rows()).toEqual(ALL.filter((label) => label !== "Size" && label !== "Epic or parent"));
    expect(drawn(page.box).filter(({ props }) => props.className === "today")).toHaveLength(0);
    server.editTicket.mockResolvedValue({ ok: true, ticket: page.ticket });
    page.find((_tag, p) => p["aria-label"] === "Blue").onClick();
    await wait(20);
    expect(server.editTicket).toHaveBeenCalledWith(expect.anything(), { color: "#2383e2" });
  });

  it("closes a ticket as Won't do from its status", async () => {
    page = await openPage();
    server.relocateTicket.mockResolvedValue({ ok: true, ticket: { ...page.ticket, status: "DONE", wontDo: true } });
    const status = page.find((_tag, p) => /-status$/.test(p.id ?? "") && "options" in p);
    expect(status.options.map((o: any) => o.label)).toEqual(["Backlog", "Next", "Doing", "Done", "Won't do"]);
    status.onChange("WONT_DO");
    await wait(20);
    expect(server.relocateTicket).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ status: "DONE", wontDo: true }));
  });

  it("offers the project's labels, and only the parents a ticket can have", async () => {
    const other = (number: number, over: object) => ({ ...page.ticket, id: `o${number}`, number, title: `Other ${number}`, ...over });
    page = await openPage({ labels: ["mine"] });
    server.fetchTickets.mockResolvedValue({ ok: true, tickets: [
      other(901, { type: "EPIC" }), other(902, { labels: ["sync"] }), other(903, { parent: 902 }), other(904, { status: "DONE" }), other(905, { parent: 901 }),
    ] });
    void page.client.refetchQueries();
    await wait(50);
    expect(row("Labels").options.map((o: any) => o.value)).toEqual(["mine", "sync"]);
    expect(row("Epic or parent").options.map((o: any) => o.value)).toEqual([901, 902, 905]);
    server.fetchTickets.mockImplementation(async () => ({ ok: true, tickets: [] }));
  });
});

const words = (props: any): string => [props.children].flat(9).filter((child) => typeof child === "string" || typeof child === "number").join("");
const button = (name: string) => page.find((tag, p) => tag === "BUTTON" && (p["aria-label"] === name || words(p) === name));
const headings = () => drawn(page.box).filter(({ tag }) => tag === "H2").map(({ props }) => words(props));

describe("the tickets around a ticket", () => {
  const other = (number: number, over: object = {}) => ({ ...page.ticket, id: `o${number}`, number, title: `Other ${number}`, parent: null, blockedBy: [], relatesTo: [], ...over });
  /** Opens a ticket and then gives its project these tickets. */
  const openAmong = async (over: Record<string, unknown>, others: () => object[]) => {
    shared.projects = [{ key: "FERN", id: "p1", name: "Fern", parked: false, repoUrl: null }];
    page = await openPage(over);
    server.fetchTickets.mockImplementation(async () => ({ ok: true, tickets: [{ ...page.ticket }, ...others()] }));
    void page.client.refetchQueries();
    await wait(60);
  };
  beforeEach(() => { server.addTicket.mockReset(); });
  afterEach(() => { shared.projects = []; server.fetchTickets.mockImplementation(async () => ({ ok: true, tickets: [] })); });

  const addOne = async () => {
    server.addTicket.mockResolvedValue({ ok: false, rejected: "invalid", message: "Refused" });
    button("Add").onClick();
    await wait(10);
    page.find((_tag, p) => /^Title of the new/.test(p["aria-label"] ?? "")).onChange({ target: { value: "Part" } });
    await wait(10);
    page.find((tag, p) => tag === "FORM" && p.className === "tk-inline").onSubmit({ preventDefault() {} });
    await wait(30);
    return server.addTicket.mock.lastCall;
  };

  it("adds a sub-ticket of the same type, and keeps its title when that fails", async () => {
    await openAmong({ type: "CHORE" }, () => []);
    expect(await addOne()).toEqual([{ key: "FERN", id: "p1" }, { title: "Part", parent: page.ticket.number, type: "CHORE" }]);
    expect(page.find((_tag, p) => p["aria-label"] === "Title of the new sub-ticket").value).toBe("Part");
    expect(drawn(page.box).filter(({ props }) => props.role === "alert").map(({ props }) => props.children)).toEqual(["Refused"]);
  });

  it("adds a feature to an epic", async () => {
    await openAmong({ type: "EPIC" }, () => []);
    expect((await addOne())[1]).toMatchObject({ type: "FEATURE" });
  });

  it("offers no sub-tickets on a sub-ticket, but does on a ticket of an epic", async () => {
    await openAmong({ parent: 801 }, () => [other(801)]);
    expect(headings()).toEqual(["Linked tickets", "Activity"]);
    page.close();
    await openAmong({ parent: 802 }, () => [other(802, { type: "EPIC" })]);
    expect(headings()).toEqual(["Sub-tickets", "Linked tickets", "Activity"]);
  });

  it("leaves Won't do out of the progress", async () => {
    await openAmong({}, () => [
      other(801, { parent: page.ticket.number, status: "DONE" }), other(802, { parent: page.ticket.number }), other(803, { parent: page.ticket.number, status: "DONE", wontDo: true }),
    ]);
    expect(words(page.find((_tag, p) => p.className === "tk-prog"))).toBe("1 of 2 done");
  });

  it("counts the sub-tickets of its tickets in an epic's progress", async () => {
    await openAmong({ type: "EPIC" }, () => [other(801, { parent: page.ticket.number }), other(802, { parent: 801, status: "DONE" }), other(803, { parent: 801, status: "DONE" })]);
    expect(words(page.find((_tag, p) => p.className === "tk-prog"))).toBe("2 of 3 done");
  });

  it("is no longer marked as blocked once the other ticket is closed from here", async () => {
    let status = "NEXT";
    await openAmong({ blockedBy: [801], waitsOn: [801] }, () => [other(801, { status })]);
    const mark = () => drawn(page.box).filter(({ props }) => props.className === "tg bad" && words(props).startsWith("Blocked by")).length;
    expect(mark()).toBe(1);
    server.relocateTicket.mockImplementation(async () => { status = "DONE"; return { ok: true, ticket: other(801, { status }) }; });
    page.find((_tag, p) => p.ariaLabel === "Status of FERN-801" || p["aria-label"] === "Status of FERN-801").onChange("DONE");
    await wait(60);
    expect(mark()).toBe(0);
  });

  it("groups its links, and removes what it blocks from the other ticket", async () => {
    await openAmong({ blockedBy: [801], relatesTo: [802] }, () => [other(801), other(802), other(803, { blockedBy: [page.ticket.number, 801] })]);
    const groups = drawn(page.box).filter(({ props }) => props.className === "tk-rel").map(({ props }) => props.children);
    expect(groups).toEqual(["Blocked by", "Blocks", "Relates to"]);
    server.editTicket.mockResolvedValue({ ok: true, ticket: page.ticket });
    button("Remove link to FERN-803").onClick();
    await wait(20);
    expect(server.editTicket).toHaveBeenLastCalledWith({ key: "FERN", number: 803, id: "o803" }, { blockedBy: [801] });
    button("Remove link to FERN-802").onClick();
    await wait(20);
    expect(server.editTicket).toHaveBeenLastCalledWith(expect.objectContaining({ id: page.ticket.id }), { relatesTo: [] });
  });
});

describe("where I left off", () => {
  const boxes = () => drawn(page.box).filter(({ props }) => ["tk-left", "tk-desc"].includes(props.className)).map(({ props }) => props.className);
  it("comes before the description, and is not on an epic", async () => {
    page = await openPage();
    expect(boxes()).toEqual(["tk-left", "tk-desc"]);
    page.close();
    page = await openPage({ type: "EPIC" });
    expect(boxes()).toEqual(["tk-desc"]);
    page.close();
    page = await openPage({ type: "EPIC", leftOff: "Written before it was an epic" });
    expect(boxes()).toEqual(["tk-left", "tk-desc"]);
  });
});

describe("activity", () => {
  const line = (id: string, day: number, over: object = {}) => ({ id, actor: "OWNER", actorName: null, text: id, createdAt: `2026-12-0${day}T00:00:00.000Z`, editedAt: null, ...over });
  const withNotes = () => openPage({
    notes: [line("mine", 1), line("theirs", 3, { actor: "ASSISTANT", actorName: "Claude" })], history: [line("Created", 2)],
  });
  const kinds = () => drawn(page.box).filter(({ tag, props }) => tag === "LI" && /^tk-(item|hist)$/.test(props.className)).map(({ props }) => props.className);
  const typeNote = (value: string) => page.find((_tag, p) => p["aria-label"] === "Add a note").onChange({ target: { value } });
  const send = () => page.find((tag, p) => tag === "FORM" && p.className === "tk-note-form").onSubmit({ preventDefault() {} });

  it("shows the newest first, and can be narrowed to notes or history", async () => {
    page = await withNotes();
    expect(kinds()).toEqual(["tk-item", "tk-hist", "tk-item"]);
    button("Notes 2").onClick();
    await wait(10);
    expect(kinds()).toEqual(["tk-item", "tk-item"]);
    button("History").onClick();
    await wait(10);
    expect(kinds()).toEqual(["tk-hist"]);
  });

  it("shows the logo of an assistant Fern knows, and the sparkle for any other", async () => {
    page = await openPage({ notes: [
      line("a", 1, { actor: "ASSISTANT", actorName: "Claude Code (fern)" }), line("b", 2, { actor: "ASSISTANT", actorName: "Codex" }),
      line("c", 3, { actor: "ASSISTANT", actorName: "Someone" }), line("d", 4, { actor: "GITHUB", actorName: "codex" }), line("e", 5),
    ] });
    expect(drawn(page.box).filter(({ tag }) => tag === "IMG").map(({ props }) => props.src)).toEqual(["/brand/codex.png", "/brand/claude.svg"]);
  });

  it("lets only your own notes be changed, and asks before deleting one", async () => {
    page = await withNotes();
    server.removeNote.mockResolvedValue({ ok: true, ticket: page.ticket });
    const named = (name: string) => drawn(page.box).filter(({ tag, props }) => tag === "BUTTON" && words(props) === name);
    expect([named("Edit").length, named("Delete").length]).toEqual([1, 1]);
    button("Delete").onClick();
    await wait(10);
    expect(page.find((_tag, p) => p["aria-label"] === "Delete this note?")).toBeTruthy();
    button("Keep").onClick();
    await wait(10);
    expect(server.removeNote).not.toHaveBeenCalled();
    button("Delete").onClick();
    await wait(10);
    button("Delete").onClick();
    await wait(20);
    expect(server.removeNote).toHaveBeenCalledWith(expect.objectContaining({ id: page.ticket.id }), "mine", page.ticket.notes.find((n: { id: string }) => n.id === "mine")!.text);
  });

  const editor = () => page.find((_tag, p) => p["aria-label"] === "Edit note");
  const sendEdit = () => drawn(page.box).filter(({ tag, props }) => tag === "FORM" && props.className === "tk-note-form").at(-1)!.props.onSubmit({ preventDefault() {} });
  const storing = () => server.editNote.mockImplementation(async (_ref: unknown, _id: string, { text, previous }: any) => {
    await new Promise((r) => setTimeout(r, 40));
    if (page.ticket.notes[0].text !== previous) return { ok: false, rejected: "invalid", message: "That note changed since you opened it" };
    page.ticket.notes = [{ ...page.ticket.notes[0], text: text.trim() }];
    return { ok: true, ticket: { ...page.ticket } };
  });

  it("saves a note you went on typing in while it was being saved", async () => {
    page = await openPage({ notes: [line("mine", 1)] });
    storing();
    button("Edit").onClick();
    await wait(10);
    editor().onChange({ target: { value: "one " } });
    await wait(5);
    sendEdit();
    await wait(10);
    editor().onChange({ target: { value: "one two" } });
    await wait(80);
    expect(editor().value).toBe("one two");
    sendEdit();
    await wait(80);
    expect([page.ticket.notes[0].text, editor(), pagesNeedingPerson()]).toEqual(["one two", undefined, []]);
  });

  it("never replaces a newer note with one you began editing earlier and came back to", async () => {
    page = await openPage({ notes: [line("mine", 1)], history: [line("Created", 2)] });
    storing();
    button("Edit").onClick();
    await wait(10);
    editor().onChange({ target: { value: "my version" } });
    button("History").onClick();
    await wait(10);
    page.ticket.notes = [{ ...page.ticket.notes[0], text: "newer, from another tab" }];
    void page.client.refetchQueries();
    await wait(50);
    button("All").onClick();
    await wait(10);
    expect(editor().value).toBe("my version");
    sendEdit();
    await wait(80);
    expect([page.ticket.notes[0].text, editor().value]).toEqual(["newer, from another tab", "my version"]);
    button("Cancel").onClick();
    await wait(10);
  });

  it("keeps an unsent note for Undo when its ticket is deleted, without asking about it meanwhile", async () => {
    page = await openPage();
    typeNote("Half a thought");
    server.removeTicket.mockReset();
    server.removeTicket.mockResolvedValue({ ok: true });
    server.bringBackTicket.mockResolvedValue({ ok: true, ticket: page.ticket });
    page.find((_tag, p) => /tk-del/.test(p.className ?? "")).onClick();
    await wait(60);
    expect(pagesNeedingPerson()).toEqual([]);
    toast.mock.calls.at(-1)![1]();
    await wait(60);
    expect(pagesNeedingPerson()).toEqual([`FERN-${page.ticket.number} note`]);
    expect(page.find((_tag, p) => p["aria-label"] === "Add a note").value).toBe("Half a thought");
    typeNote("");
  });

  it("keeps a note that was not saved, and signing out asks about it", async () => {
    page = await openPage();
    server.addNote.mockResolvedValueOnce({ ok: false, rejected: "failed" });
    typeNote("A thought");
    await wait(10);
    expect(pagesNeedingPerson()).toEqual([`FERN-${page.ticket.number} note`]);
    send();
    await wait(30);
    const box = () => page.find((_tag, p) => p["aria-label"] === "Add a note");
    expect([box().value, box()["aria-invalid"]]).toEqual(["A thought", true]);
    server.addNote.mockResolvedValue({ ok: true, ticket: page.ticket });
    send();
    await wait(30);
    expect([box().value, pagesNeedingPerson()]).toEqual(["", []]);
  });
});

describe("Delete", () => {
  it("pressed twice deletes once, and keeps its Undo", async () => {
    page = await openPage();
    let gone = false;
    server.removeTicket.mockReset();
    server.removeTicket.mockImplementation(async () => {
      await new Promise((r) => setTimeout(r, 30));
      if (gone) return { ok: false, rejected: "missing" };
      gone = true;
      return { ok: true };
    });
    const press = page.find((_tag, p) => /tk-del/.test(p.className ?? ""));
    press.onClick();
    await wait(15);
    press.onClick();
    await wait(300);
    expect(server.removeTicket).toHaveBeenCalledTimes(1);
    expect(toast.mock.calls.map(([message, undo]) => [message, !!undo])).toEqual([[`FERN-${page.ticket.number} deleted`, true]]);
  });
});

describe("a step in the preview", () => {
  it("keeps its checkbox when pressing the mouse takes the focus elsewhere, so the click arrives", async () => {
    page = await openPage({ description: "- [ ] Try it" });
    await vi.waitFor(async () => { await wait(20); expect(steps()).toHaveLength(1); });
    const [before] = steps();
    page.type("title", "New title");
    await wait(5);
    page.find((tag, p) => tag === "SECTION" && !!p.onBlur).onBlur();
    await wait(300);
    expect(page.ticket.title).toBe("New title");
    expect(steps()[0].node === before.node).toBe(true);
  });
  const steps = () => drawn(page.box).filter(({ tag, props }) => tag === "INPUT" && props.type === "checkbox");
});

describe("an optional field with a value that is refused", () => {
  it("keeps Other link on screen while a new ticket's link is typed again", async () => {
    page = await openPage();
    shared.projects = [{ key: "FERN", id: "p1", name: "Fern", parked: false }];
    localStorage.setItem("fern.ticket.draft.u1.new", JSON.stringify({ key: "FERN", projectId: "p1", title: "x", description: "", type: "BUG", status: "BACKLOG", showOnToday: false, fields: { linkUrl: "https://a.test" }, at: Date.now() }));
    const box: any = document.createElement("div");
    const root = createRoot(box);
    root.render(createElement(QueryClientProvider, { client: new QueryClient() } as { client: QueryClient; children: ReactNode }, createElement(NewTicketPage, { projectKey: "FERN" })));
    await wait(50);
    const link = () => drawn(box).find(({ props }) => /-linkUrl$/.test(props.id ?? ""));
    link()!.props.onChange({ target: { value: "" } });
    await wait(20);
    expect(link()?.tag).toBe("INPUT");
    root.unmount();
    localStorage.removeItem("fern.ticket.draft.u1.new");
    shared.projects = [];
  });

  it("says so when you leave the page inside Fern", async () => {
    page = await openPage({ linkUrl: "https://fern.test" });
    page.find((tag, p) => tag === "INPUT" && p.type === "url").onChange({ target: { value: "fern" } });
    await wait(5);
    page.draw("hidden");
    await wait(50);
    expect(toast.mock.calls.map(([message]) => message)).toEqual(["Other link was not saved. A link must start with http:// or https://."]);
    expect(server.editTicket).not.toHaveBeenCalled();
  });

  it("leaves Delete's Undo on screen when the page goes away because of the delete", async () => {
    page = await openPage({ linkUrl: "https://fern.test" });
    server.removeTicket.mockReset();
    server.removeTicket.mockResolvedValue({ ok: true });
    page.find((tag, p) => tag === "INPUT" && p.type === "url").onChange({ target: { value: "fern" } });
    await wait(5);
    page.find((_tag, p) => /tk-del/.test(p.className ?? "")).onClick();
    await wait(300); // the next page takes longer than the delete
    page.draw("hidden");
    await wait(50);
    expect(toast.mock.calls.map(([message]) => message)).toEqual([`FERN-${page.ticket.number} deleted`]);
  });
});

describe("signing out with an optional field that is not saved", () => {
  const link = (value: string) => page.find((tag, p) => tag === "INPUT" && p.type === "url").onChange({ target: { value } });

  it("asks first about a refused value", async () => {
    page = await openPage({ linkUrl: "https://fern.test" });
    link("fern");
    await wait(5);
    expect(await saveOpenPages()).toEqual([]);
    expect(pagesNeedingPerson()).toEqual([`FERN-${page.ticket.number} Other link`]);
    const print = unstoredPrint();
    link("fern2");
    expect(unstoredPrint()).not.toBe(print);
    page.draw("hidden");
    await wait(20);
    expect(pagesNeedingPerson()).toEqual([]);
  });

  it("waits for a save that is still out, and then has nothing to ask", async () => {
    page = await openPage({ linkUrl: "https://fern.test" });
    server.editTicket.mockImplementation(async (_ref: unknown, patch: object) => {
      await new Promise((r) => setTimeout(r, 40));
      Object.assign(page.ticket, patch);
      return { ok: true, ticket: { ...page.ticket } };
    });
    link("https://fern.test/2");
    await wait(5);
    page.find((tag, p) => tag === "INPUT" && p.type === "url").onBlur(); // pressing Sign out takes the cursor out
    const saved = saveOpenPages();
    await wait(200);
    expect([await saved, pagesNeedingPerson()]).toEqual([[], []]);
    expect(server.editTicket).toHaveBeenCalledTimes(1);
  });
});

describe("Keep as draft on a new ticket", () => {
  const box: any = document.createElement("div");
  const root = createRoot(box);
  const keep = () => drawn(box).find(({ tag, props }) => tag === "BUTTON" && props.children === "Keep as draft")!.props.onClick();

  it("stays and says why while the browser does not hold the draft, and goes once it does", async () => {
    page = await openPage();
    shared.projects = [{ key: "FERN", id: "p1", name: "Fern", parked: false }];
    const refuse = vi.spyOn(localStorage, "setItem").mockImplementation(() => { throw new Error("full"); });
    const client = new QueryClient();
    root.render(createElement(QueryClientProvider, { client } as { client: QueryClient; children: ReactNode }, createElement(NewTicketPage, { projectKey: "FERN" })));
    await wait(50);
    drawn(box).find(({ props }) => props["aria-label"] === "Title")!.props.onChange({ target: { value: "Undo" } });
    await wait(20);
    keep();
    await wait(20);
    expect(shared.router.push).not.toHaveBeenCalled();
    expect(drawn(box).filter(({ props }) => props.role === "alert").map(({ props }) => props.children)).toEqual([expect.stringMatching(/would not store/)]);
    refuse.mockRestore();
    keep();
    expect(shared.router.push).toHaveBeenCalledWith("/projects/FERN");
    root.unmount();
    localStorage.removeItem("fern.ticket.draft.u1.new");
    shared.projects = [];
  });
});

describe("Create another on a new ticket", () => {
  it("empties the text, keeps the fields and stays on the page", async () => {
    page = await openPage();
    shared.projects = [{ key: "FERN", id: "p1", name: "Fern", parked: false }];
    shared.router.replace.mockClear();
    server.addTicket.mockResolvedValue({ ok: true, ticket: { ...page.ticket, id: "made", number: 1 } });
    const focus = vi.spyOn((document.createElement("div") as any).constructor.prototype, "focus");
    const box: any = document.createElement("div");
    const root = createRoot(box);
    root.render(createElement(QueryClientProvider, { client: new QueryClient() } as { client: QueryClient; children: ReactNode }, createElement(NewTicketPage, { projectKey: "FERN" })));
    await wait(50);
    const find = (is: (tag: string, props: any) => boolean): any => drawn(box).find(({ tag, props }) => is(tag, props))!.props;
    const types = () => drawn(box).filter(({ tag, props }) => tag === "BUTTON" && "aria-pressed" in props && !props.className && props["aria-pressed"]).map(({ props }) => props.children);
    find((_tag, p) => p.children === "Epic").onClick();
    find((_tag, p) => p.children === "Chore").onClick();
    find((_tag, p) => p["aria-label"] === "Title").onChange({ target: { value: "One" } });
    find((_tag, p) => /-priority$/.test(p.id ?? "") && "options" in p).onChange("HIGH");
    find((_tag, p) => p.type === "checkbox").onChange({ target: { checked: true } });
    await wait(20);
    focus.mockClear();
    find((tag, p) => tag === "BUTTON" && p.children === "Create ticket").onClick();
    await wait(50);
    expect([focus.mock.calls.length, find((_tag, p) => /-priority$/.test(p.id ?? "") && "options" in p).value]).toEqual([1, "HIGH"]);
    focus.mockRestore();
    expect(server.addTicket).toHaveBeenLastCalledWith({ key: "FERN", id: "p1" }, expect.objectContaining({ title: "One", type: "CHORE" }));
    expect([find((_tag, p) => p["aria-label"] === "Title").value, types()]).toEqual(["", ["Chore"]]);
    expect(shared.router.replace).not.toHaveBeenCalled();
    root.unmount();
    shared.projects = [];
  });
});

describe("a new ticket whose project was deleted and made again while it was being written", () => {
  it("is not filed, says so, and goes to the new project once that is picked", async () => {
    page = await openPage();
    const box: any = document.createElement("div");
    const root = createRoot(box);
    const client = new QueryClient();
    const draw = (id: string) => {
      shared.projects = [{ key: "FERN", id, name: "Fern", parked: false }];
      root.render(createElement(QueryClientProvider, { client } as { client: QueryClient; children: ReactNode }, createElement(NewTicketPage, { projectKey: "FERN" })));
    };
    const find = (is: (tag: string, props: any) => boolean): any => drawn(box).find(({ tag, props }) => is(tag, props))!.props;
    const picker = () => find((_tag, p) => /-project$/.test(p.id ?? "") && "options" in p);
    const create = () => find((tag, p) => tag === "BUTTON" && p.children === "Create ticket").onClick();
    server.addTicket.mockImplementation(async (project: any) =>
      (project.id === "p2" ? { ok: true, ticket: { ...page.ticket, id: "made", number: 1 } } : { ok: false, rejected: "missing" }));
    draw("p1");
    await wait(50);
    expect(picker().value).toBe("p1");
    find((_tag, p) => p["aria-label"] === "Title").onChange({ target: { value: "Undo" } });
    draw("p2");
    await wait(20);
    expect(picker()).toMatchObject({ value: null, placeholder: "Choose a project", options: [{ value: "p2", label: "Fern" }] });
    create();
    await wait(50);
    expect(server.addTicket).toHaveBeenLastCalledWith({ key: "FERN", id: "p1" }, expect.objectContaining({ title: "Undo" }));
    expect(drawn(box).filter(({ props }) => props.role === "alert").map(({ props }) => props.children)).toEqual(["That project is no longer there"]);
    picker().onChange("p2");
    await wait(20);
    create();
    await wait(50);
    expect(server.addTicket).toHaveBeenLastCalledWith({ key: "FERN", id: "p2" }, expect.objectContaining({ title: "Undo" }));
    expect(shared.router.replace).toHaveBeenCalledWith("/projects/FERN/1");
    root.unmount();
    shared.projects = [];
  });
});
