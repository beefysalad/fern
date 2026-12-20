import { describe, expect, it, vi } from "vitest";

vi.mock("@/app/actions/preferences", () => ({}));
vi.mock("@/app/actions/events", () => ({}));
vi.mock("@/app/actions/tasks", () => ({}));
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
