import { beforeEach, expect, it, vi } from "vitest";
import { drawn } from "./projects/fake-dom";

const s = vi.hoisted(() => ({ hiddenPages: [] as string[], tasks: [] as object[], tickets: [] as object[], todays: [] as object[], bills: [] as object[], habits: [] as object[], asked: {} as Record<string, boolean>, minutes: 720 }));
vi.mock("next/link", async () => {
  const { createElement: draw } = await import("react");
  return { default: (props: object) => draw("a", props) };
});
vi.mock("../store", () => ({ useFern: () => ({ s: { tasks: s.tasks } }) }));
vi.mock("../hooks/sleep", () => ({ useSleep: vi.fn() }));
vi.mock("../hooks/flow", () => ({ useFlowTimer: vi.fn() }));
vi.mock("../hooks/account", () => ({ useAccountDay: () => ({ userId: "u1", now: { minutes: s.minutes }, preferences: { data: { hiddenPages: s.hiddenPages } } }) }));
const read = <T,>(name: string, on: boolean, value: T, none: T) => { s.asked[name] = on; return on ? value : none; };
vi.mock("../hooks/doing-tickets", () => ({ useDoingTickets: (on: boolean) => ({ data: read("projects", on, s.tickets, []), isError: false }) }));
vi.mock("../hooks/today-tickets", () => ({ useTodayTickets: (on: boolean) => ({ tickets: read("today", on, s.todays, []) }) }));
vi.mock("../hooks/money", () => ({ useMoney: (on: boolean) => ({ money: { bills: read("money", on, s.bills, []) }, isPending: false, isError: false }) }));
vi.mock("../hooks/habits", () => ({ useHabits: (on: boolean) => ({ habits: read("habits", on, s.habits, []), isPending: false, isError: false }) }));

import { createElement, type ComponentType } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { useHomeDay } from "../hooks/home-day";
import type { CardProps } from "./virtual-home/cards";
import { PLAIN_DAY, type Day } from "./virtual-home/day";
import { BoardCard, PlantsCard, TableCard } from "./virtual-home/day-cards";

const show = (card: ComponentType<CardProps>) => {
  const box = document.createElement("div");
  flushSync(() => createRoot(box).render(createElement(card, { onClose: vi.fn(), onStep: vi.fn() })));
  return drawn(box as never);
};
type Page = ReturnType<typeof show>;
const words = (value: unknown): string => (Array.isArray(value) ? value.map(words).join("") : typeof value === "string" || typeof value === "number" ? String(value) : value && typeof value === "object" && "props" in value ? words((value as { props: { children?: unknown } }).props.children) : "");
const text = (page: Page, tag: string) => page.filter((e) => e.tag === tag).map((e) => words(e.props.children));
const day = () => {
  let seen: Day | null = null;
  const Probe = () => { seen = useHomeDay(); return null; };
  flushSync(() => createRoot(document.createElement("div")).render(createElement(Probe)));
  return seen!;
};

beforeEach(() => Object.assign(s, {
  hiddenPages: [], asked: {}, minutes: 720,
  tasks: [{ id: "1", title: "<b>Call</b>", due: 0, done: false }, { id: "2", title: "Plan", due: 0, done: true }],
  tickets: [{ id: "t", key: "FERN", number: 29, title: "Reacts" }],
  todays: [{ id: "n", key: "FERN", number: 1, title: "Nudge" }],
  bills: [{ id: "b", name: "Internet", due: 2, amt: 1500, paid: false }],
  habits: [{ cells: ["done", "done", "done", "done", "miss"] }],
}));

it("tells the home only shapes and states, never a name or an amount", () => {
  expect(day()).toEqual({ light: "day", plants: "bloom", board: [false, false, true], ticket: true, mail: true });
  expect(JSON.stringify(day())).not.toMatch(/Call|Plan|Nudge|Reacts|Internet|1500/);
});
it("does not read what is switched off, and leaves the home as it always looked", () => {
  s.hiddenPages = ["tasks", "projects", "habits", "money"];
  expect(day()).toEqual(PLAIN_DAY);
  expect(s.asked).toEqual({ projects: false, today: false, money: false, habits: false });
  for (const [card, page] of [[BoardCard, "All tasks"], [TableCard, "Money"], [PlantsCard, "Habits"]] as const) expect(text(show(card), "P").join(" ")).toContain(`${page} is switched off`);
});
it("lists what is on Today and the ticket in Doing as plain text", () => {
  const page = show(BoardCard);
  expect(text(page, "P")[0]).toBe("Today, 1 of 3 done.");
  expect(text(page, "LI")).toEqual([expect.stringContaining("Nudge"), "<b>Call</b>", "Plan (done)", expect.stringContaining("Reacts")]);
});
it("shows what is due and how much on the card, or that there are no letters", () => {
  expect(text(show(TableCard), "LI")[0]).toMatch(/^InternetDue in 2 days · ₱1,500/);
  s.bills = [{ id: "b", name: "Internet", due: 9, amt: 1500, paid: false }];
  expect(text(show(TableCard), "P").join(" ")).toContain("No letters");
});
it("says how the week went, and that dry plants recover", () => {
  expect(text(show(PlantsCard), "P").join(" ")).toContain("You kept 4 of 5 habits in the last 7 days.");
  s.habits = [{ cells: ["miss", "miss", "miss"] }];
  expect(text(show(PlantsCard), "P").join(" ")).toMatch(/thirsty.*never die/);
});
