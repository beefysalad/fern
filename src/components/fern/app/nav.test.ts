/* eslint-disable @typescript-eslint/no-explicit-any -- A stand-in for the page, as there is no DOM library here. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { drawn } from "./projects/fake-dom";

const shared = vi.hoisted(() => ({
  s: { tasks: [] as unknown[], events: [], list: "all", tab: "all" }, projects: [] as unknown[], preferences: {} as object,
  setList: vi.fn(), setTab: vi.fn(), toast: vi.fn(),
}));
vi.mock("@/lib/auth-client", () => ({ authClient: { useSession: () => ({ data: null }) } }));
vi.mock("@/components/fern/store", () => ({
  useHydrated: () => true,
  useFern: () => ({ s: shared.s, setList: shared.setList, setTab: shared.setTab, toast: shared.toast, leaveForView: () => {}, setSideOpen: () => {}, openTaskDialog: () => {}, openPal: () => {} }),
}));
vi.mock("@/components/fern/hooks/projects", () => ({ useProjects: () => ({ projects: shared.projects }) }));
vi.mock("@/components/fern/hooks/habits", () => ({ useHabits: () => ({ due: [1, 2], doneCount: 1 }) }));
vi.mock("@/components/fern/hooks/account", () => ({ useAccountDay: () => ({ today: "2026-12-25", preferences: { data: shared.preferences } }) }));
vi.mock("@tanstack/react-query", async (original) => ({ ...(await original<object>()), useQueryClient: () => ({}) }));
vi.mock("next/navigation", () => ({ usePathname: () => "/today", useRouter: () => ({}) }));
vi.mock("next/link", async () => {
  const { createElement: draw } = await import("react");
  return { default: (props: any) => draw("a", { ...props, prefetch: undefined }) };
});
vi.mock("@/components/ui/popover", async () => {
  const { createElement: draw } = await import("react");
  return { Popover: ({ children }: any) => children, PopoverTrigger: (props: object) => draw("button", props), PopoverContent: ({ children }: any) => draw("section", null, children) };
});
vi.mock("./flow-status", () => ({ FlowPill: () => null }));
vi.mock("../reminder-bell", () => ({ ReminderBell: () => null }));
vi.mock("../intro/spotlight", () => ({ Spotlight: () => null, TourButton: () => null }));
vi.mock("../theme", () => ({ ThemeToggle: () => null }));
vi.mock("../intro/page-intro", () => ({ PageIntro: () => null }));
vi.mock("./board", () => ({ Board: () => null }));
vi.mock("./shared", async () => {
  const { createElement: draw } = await import("react");
  return { PageHeader: ({ title }: any) => draw("h1", { title }), TaskRow: ({ t }: any) => draw("p", { title: t.name }) };
});

import { createElement, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { MoreSheet } from "./mobile-nav";
import { Sidebar } from "./shell";
import { TasksView } from "./tasks";

const show = (element: ReactElement) => {
  const box: any = document.createElement("div");
  flushSync(() => createRoot(box).render(element));
  return drawn(box);
};
const links = (page: ReturnType<typeof show>) => page.filter(({ tag }) => tag === "A").map(({ props }) => props.href);
const project = (key: string, pinnedAt: string | null) => ({ id: key, key, name: key, color: "#7a2fc2", parked: false, pinnedAt, logo: null as string | null });

vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }));

beforeEach(() => {
  shared.s = { tasks: [{ id: "1", name: "Invoice", list: "Work", due: 0, done: false }, { id: "2", name: "Dentist", list: "Health", due: null, done: false }], events: [], list: "all", tab: "all" };
  shared.projects = [project("AA", null), project("BB", "2026-12-25T00:00:00.000Z")];
  shared.preferences = { hiddenPages: [], useFor: [] };
  shared.setList.mockClear();
});

describe.each([
  ["the sidebar", (view: string, openKey?: string) => show(createElement(Sidebar, { view, openKey, userSlot: null }))],
  ["the phone's More sheet", (view: string) => show(createElement(MoreSheet, { view, userSlot: null }))],
])("%s", (_name, draw) => {
  it("links to pinned projects only, with Settings and Sign out", () => {
    const page = draw("today");
    expect(links(page).filter((href) => href.startsWith("/projects/"))).toEqual(["/projects/BB"]);
    expect(links(page)).toContain("/settings");
  });
  it("shows no project when none is pinned, or when Projects is switched off", () => {
    shared.projects = [project("AA", null)];
    expect(links(draw("today")).some((href) => href.startsWith("/projects/"))).toBe(false);
    shared.projects = [project("BB", "2026-12-25T00:00:00.000Z")];
    shared.preferences = { hiddenPages: ["projects"], useFor: [] };
    expect(links(draw("today")).some((href) => href.startsWith("/projects"))).toBe(false);
  });
});

it("shows a pinned project's logo in both menus instead of its dot", () => {
  shared.projects = [{ ...project("BB", "2026-12-25T00:00:00.000Z"), logo: "b.png" }];
  for (const menu of [show(createElement(Sidebar, { view: "today", userSlot: null })), show(createElement(MoreSheet, { view: "today", userSlot: null }))]) {
    expect(menu.filter(({ tag }) => tag === "IMG").map(({ props }) => props.src)).toContain("/api/projects/BB/logo/b.png");
  }
});

it("shows Virtual Home in the sidebar, but not on the phone", () => {
  expect(links(show(createElement(Sidebar, { view: "today", userSlot: null })))).toContain("/virtual-home");
  expect(links(show(createElement(MoreSheet, { view: "today", userSlot: null })))).not.toContain("/virtual-home");
});

describe("the sidebar", () => {
  const on = (view: string, openKey?: string) => show(createElement(Sidebar, { view, openKey, userSlot: null }))
    .filter(({ tag, props }) => tag === "A" && / on$/.test(props.className ?? "")).map(({ props }) => props.href);
  it("marks the open project when it is pinned, and Projects when it is not", () => {
    expect(on("projects", "BB")).toEqual(["/projects/BB"]);
    expect(on("projects", "AA")).toEqual(["/projects"]);
  });
  it("keeps All tasks marked whichever list is chosen", () => {
    shared.s.list = "Work";
    expect(on("tasks")).toEqual(["/tasks"]);
  });
  it("counts only Today, All tasks and Habits", () => {
    const page = show(createElement(Sidebar, { view: "today", userSlot: null }));
    expect(page.filter(({ tag, props }) => tag === "SPAN" && props.className === "cnt").map(({ props }) => props.children)).toEqual([1, 2, "1/2"]);
  });
});

describe("lists on the Tasks page", () => {
  const filters = (page: ReturnType<typeof show>) => page.filter(({ props }) => /^ls-f( on)?$/.test(props.className ?? ""));
  it("offers All and the person's lists, and chooses one", () => {
    shared.preferences = { hiddenPages: [], useFor: ["work", "health"] };
    const buttons = filters(show(createElement(TasksView)));
    expect(buttons.map(({ props }) => props["aria-pressed"])).toEqual([true, false, false]);
    buttons[2].props.onClick();
    expect(shared.setList).toHaveBeenLastCalledWith("Health");
    buttons[0].props.onClick();
    expect(shared.setList).toHaveBeenLastCalledWith("all");
  });
  it("shows only the chosen list's tasks, and keeps its button even when Settings leaves that list out", () => {
    shared.preferences = { hiddenPages: [], useFor: ["work"] };
    shared.s.list = "Health";
    const page = show(createElement(TasksView));
    expect(page.filter(({ tag }) => tag === "P").map(({ props }) => props.title)).toEqual(["Dentist"]);
    expect(filters(page).map(({ props }) => props["aria-pressed"])).toEqual([false, false, true]);
  });
});
