import type { Category, FernState, ListName, WidgetKey } from "./types";

export const LISTS: Record<ListName, string> = {
  Work: "#2383e2",
  Personal: "#9065b0",
  Health: "#0f7b6c",
  Home: "#d9730d",
};

export const CAT: Record<Category, string> = {
  Housing: "#2383e2",
  Food: "#d9730d",
  Transport: "#9065b0",
  Fun: "#d44c47",
  Health: "#0f7b6c",
  Other: "#9a9893",
};

export const DEFAULT_ORDER: WidgetKey[] = ["focus", "schedule", "pages", "reminders", "habits", "money"];

/**
 * Turns any saved layout into a valid one: the old "inbox" becomes "pages", unknown names and repeats are dropped,
 * and any widget that is missing is added at the end. The server read and the client both use this.
 */
export function normalizeWidgetOrder(order: readonly string[] | null | undefined): WidgetKey[] {
  const known = DEFAULT_ORDER as string[];
  const out: WidgetKey[] = [];
  for (const raw of order ?? []) {
    const key = raw === "inbox" ? "pages" : raw;
    if (known.includes(key) && !out.includes(key as WidgetKey)) out.push(key as WidgetKey);
  }
  for (const key of DEFAULT_ORDER) if (!out.includes(key)) out.push(key);
  return out;
}

/** Deterministic pseudo-random habit history: 77 seeded days followed by the last 7. */
function mkH(last7: number[], seed: number, p: number): number[] {
  let x = seed;
  const r = () => (x = (x * 9301 + 49297) % 233280) / 233280;
  return [...Array(77)].map((): number => (r() < p ? 1 : 0)).concat(last7);
}

export function createInitialState(): FernState {
  return {
    list: "all",
    tab: "all",
    order: [...DEFAULT_ORDER],
    wk: 0,
    tasks: [],
    events: [],
    habits: [
      { n: "Read 20 minutes", d: mkH([1, 1, 0, 1, 1, 1, 0], 3, 0.62) },
      { n: "Workout", d: mkH([1, 0, 1, 1, 0, 1, 1], 11, 0.55) },
      { n: "Water, 2 litres", d: mkH([0, 1, 1, 1, 1, 1, 0], 23, 0.7) },
      { n: "Meditate", d: mkH([0, 0, 1, 0, 1, 1, 0], 41, 0.4) },
    ],
    money: {
      tx: [
        { id: 1, name: "Rent", cat: "Housing", amt: 1150, day: -6 },
        { id: 2, name: "Groceries", cat: "Food", amt: 96.4, day: -5 },
        { id: 3, name: "Metro card", cat: "Transport", amt: 40, day: -5 },
        { id: 4, name: "Dinner with Sam", cat: "Food", amt: 58.2, day: -3 },
        { id: 5, name: "Cinema", cat: "Fun", amt: 24, day: -3 },
        { id: 6, name: "Pharmacy", cat: "Health", amt: 18.75, day: -2 },
        { id: 7, name: "Coffee", cat: "Food", amt: 4.5, day: -1 },
        { id: 8, name: "Groceries", cat: "Food", amt: 72.1, day: -1 },
      ],
      bills: [
        { id: "b1", name: "Electricity", cat: "Housing", amt: 84.2, due: -1, paid: false, task: 6 },
        { id: "b2", name: "Internet", cat: "Housing", amt: 45, due: 3, paid: false },
        { id: "b3", name: "Phone", cat: "Housing", amt: 32, due: 9, paid: false },
        { id: "b4", name: "Car insurance", cat: "Transport", amt: 118, due: 15, paid: false },
      ],
      subs: [
        { name: "Netflix", amt: 15.49, renew: 2 },
        { name: "Spotify", amt: 11.99, renew: 6 },
        { name: "iCloud storage", amt: 2.99, renew: 11 },
        { name: "Gym", amt: 39, renew: 18 },
      ],
    },
  };
}

export const NAVMETA = {
  today: ["Today", "sun"],
  "virtual-home": ["Virtual Home", "home"],
  pages: ["Pages", "doc"],
  briefings: ["Briefings", "spark"],
  vault: ["Vault", "bookmark"],
  passwords: ["Passwords", "lock"],
  tasks: ["Tasks", "tasks"],
  projects: ["Projects", "ticket"],
  calendar: ["Calendar", "cal"],
  flow: ["Flow", "timer"],
  habits: ["Habits", "flame"],
  sleep: ["Sleep", "moon"],
  money: ["Money", "money"],
  settings: ["Settings", "sliders"],
} as const;

/**
 * The sidebar's pages, in order: [route, label, icon]. The real sidebar and the onboarding preview both draw from this.
 * Grouped in sidebar.ts: Today and Virtual Home, then Plan (what you write and schedule), then Track (what you log).
 */
export const SIDEBAR_NAV = [
  ["today", "Today", "sun"],
  ["virtual-home", "Virtual Home", "home"],
  ["tasks", "All tasks", "tasks"],
  ["projects", "Projects", "ticket"],
  ["calendar", "Calendar", "cal"],
  ["pages", "Pages", "doc"],
  ["briefings", "Briefings", "spark"],
  ["vault", "Vault", "bookmark"],
  ["passwords", "Passwords", "lock"],
  ["flow", "Flow", "timer"],
  ["habits", "Habits", "flame"],
  ["sleep", "Sleep", "moon"],
  ["money", "Money", "money"],
] as const;

export const BRANDS = ["Google Calendar", "Outlook", "Notion import", "Apple Reminders", "Todoist import", "Slack", "Linear", "Google Drive", "Fastmail"];
