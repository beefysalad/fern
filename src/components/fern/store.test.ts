import { describe, expect, it, vi } from "vitest";

vi.mock("@/app/actions/preferences", () => ({}));
vi.mock("@/app/actions/events", () => ({}));
vi.mock("@/app/actions/tasks", () => ({}));
import type { TicketCard } from "@/lib/fern/tickets";
import { palItems } from "./store";

describe("command palette navigation", () => {
  it("opens Passwords from the full list or a name search", () => {
    const expected = { k: "nav", label: "Open Passwords", v: "passwords" };
    expect(palItems("")).toContainEqual(expected);
    expect(palItems("passwords")).toContainEqual(expected);
    expect(palItems("calendar")).not.toContainEqual(expected);
  });
});

describe("quick add rows", () => {
  const now = { ymd: "2026-12-20", minutes: 13 * 60 };
  const kinds = (q: string) => palItems(q, now).map((it) => it.k);

  it("offers a task first for a time, with the event and the full form after it", () => {
    const [task, event, form] = palItems("call mom tomorrow 6pm", now, "Health");
    expect(task).toMatchObject({ k: "task", label: "Call mom", quick: { date: "2026-12-21", time: 1080, list: "Health" } });
    expect(task.facts).toEqual([{ text: "Tomorrow, Mon, Dec 21", got: true }, { text: "6:00 PM", got: true }, { text: "Health", got: false }]);
    expect(event).toMatchObject({ k: "event", label: "Call mom" });
    expect(event.facts?.[1].text).toBe("6:00 PM to 7:00 PM");
    expect(form).toMatchObject({ k: "form", as: "task", quick: { list: "Health" } });
  });
  it("offers the event first for a length, and no event without a time", () => {
    expect(kinds("dentist fri 2-3pm")).toEqual(["event", "task", "form"]);
    expect(palItems("dentist fri 2-3pm", now)[2].as).toBe("event");
    expect(kinds("party dec 28")).toEqual(["task", "form"]);
  });
  it("leads to a page or command whose name is typed, before making a task of it", () => {
    expect(palItems("calendar", now)[0]).toMatchObject({ k: "nav", v: "calendar" });
    expect(palItems("today", now)[0]).toMatchObject({ k: "nav", v: "today" });
    expect(kinds("dark")[0]).toBe("theme");
    expect(palItems("go to calendar", now)[0]).toMatchObject({ k: "nav", v: "calendar" });
    expect(palItems("start a flow session", now)[0]).toMatchObject({ k: "flow" });
    expect(palItems("toggle light and dark theme", now)[0]).toMatchObject({ k: "theme" });
    expect(kinds("go to")[0]).toBe("task");
    expect(kinds("go to the store")[0]).toBe("task");
    expect(kinds("calendar cleanup")[0]).toBe("task");
    expect(kinds("go")[0]).toBe("task");
  });
  it("cannot save a line before the account's day is known", () => {
    expect(palItems("call mom tomorrow").length).toBe(0);
  });
});

describe("project and ticket rows", () => {
  const now = { ymd: "2026-12-24", minutes: 13 * 60 };
  const projects = [{ key: "FERN", id: "p-FERN", name: "Fern" }, { key: "TRIP", id: "p-TRIP", name: "Travel App" }];
  const ticket = (key: string, number: number, title: string) => ({ key, number, title }) as TicketCard;
  const rows = (q: string, found: TicketCard[] = [], active = projects) => palItems(q, now, "Personal", { projects: active, found });

  it("offers the ticket first, with the task rows still after it", () => {
    const [first, ...rest] = rows("fern bug: crash tomorrow 6pm");
    expect(first).toMatchObject({ k: "ticket", label: "Add ticket to Fern", ticket: { key: "FERN", type: "BUG", title: "crash tomorrow 6pm" } });
    expect(first.facts?.map((f) => f.text)).toEqual(["Bug", "crash tomorrow 6pm"]);
    expect(rest).toEqual(palItems("fern bug: crash tomorrow 6pm", now));
  });
  it("opens a typed id at once, before the search replies", () => {
    const [first, ...rest] = rows("fern-12");
    expect(first).toEqual({ k: "open", label: "Open FERN-12", hint: "Ticket", href: "/projects/FERN/12" });
    expect(rest).toEqual(palItems("fern-12", now));
  });
  it("keeps that row first after the reply, adds its title and no second row", () => {
    const got = rows("fern-12", [ticket("FERN", 12, "Undo gets stuck"), ticket("FERN", 3, "Like fern-12")]);
    expect(got[0]).toEqual({ k: "open", label: "Open FERN-12", hint: "Ticket", href: "/projects/FERN/12", facts: [{ text: "Undo gets stuck", got: false }] });
    expect(got.filter((it) => it.href === "/projects/FERN/12")).toHaveLength(1);
    expect(got.at(-1)).toMatchObject({ href: "/projects/FERN/3" });
    // The same row to the box, so the mark stays on it.
    expect([got[0].k, got[0].href]).toEqual([rows("fern-12")[0].k, rows("fern-12")[0].href]);
  });
  it("opens no id for an unknown or parked project, or for a line with more than the id", () => {
    for (const q of ["nope-12", "trip-12", "fern-12 call the bank"]) {
      expect(rows(q, [], [projects[0]]).some((it) => it.k === "open")).toBe(false);
    }
  });
  it("adds found tickets and named projects after everything else", () => {
    const got = rows("travel", [ticket("FERN", 4, "Travel notes")]);
    const before = palItems("travel", now);
    expect(got.slice(0, before.length)).toEqual(before);
    expect(got.slice(before.length).map((it) => it.href)).toEqual(["/projects/TRIP", "/projects/FERN/4"]);
    expect(rows("trip").at(-1)).toEqual({ k: "open", label: "Open Travel App", hint: "Project", href: "/projects/TRIP" });
  });
  it("leaves a parked project out everywhere", () => {
    const active = [projects[0]];
    expect(rows("trip bug: x", [], active)).toEqual(palItems("trip bug: x", now));
    expect(rows("travel", [ticket("TRIP", 1, "Travel")], active)).toEqual(palItems("travel", now));
    expect(rows("trip-1", [ticket("TRIP", 1, "Travel")], active)).toEqual(palItems("trip-1", now));
  });
  it("changes nothing without projects, or before anything is typed", () => {
    for (const q of ["", "fern", "fern bug: x", "call mom tomorrow 6pm"]) {
      expect(palItems(q, now, "Personal", { projects: [], found: [] })).toEqual(palItems(q, now));
    }
    expect(rows("")).toEqual(palItems("", now));
    expect(rows("fern watering tomorrow").some((it) => it.k === "ticket")).toBe(false);
  });
});

describe("Virtual Home in Quick add", () => {
  const now = { ymd: "2026-12-25", minutes: 600 };
  const home = { k: "nav", label: "Go to Virtual Home", v: "virtual-home" };
  it("opens the page when its name is typed with a space, instead of adding a task", () => {
    for (const q of ["virtual home", "virtual", "go to virtual home"]) expect(palItems(q, now)[0]).toMatchObject(home);
  });
  it("is left out of the phone layout", () => {
    expect(palItems("")).toContainEqual(home);
    expect(palItems("", null, "Personal", { projects: [], found: [], phone: true })).not.toContainEqual(home);
  });
});
