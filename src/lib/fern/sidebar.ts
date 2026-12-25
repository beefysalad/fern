import { SIDEBAR_NAV } from "./data";

export type SidebarPage = (typeof SIDEBAR_NAV)[number];
export type SidebarKey = SidebarPage[0];
export type SidebarSection = { title: string | null; pages: SidebarPage[] };

/** Today, with Virtual Home under it; Plan is what you write and schedule; Track is what you log. */
const GROUPS: { title: string | null; keys: SidebarKey[] }[] = [
  { title: null, keys: ["today", "virtual-home"] },
  { title: "Plan", keys: ["tasks", "projects", "calendar", "pages", "briefings", "vault", "passwords"] },
  { title: "Track", keys: ["flow", "habits", "sleep", "money"] },
];

/** Pages a person can take out of the sidebar. Today always stays; Settings sits apart and always stays too. */
export const HIDEABLE_PAGES = SIDEBAR_NAV.map(([k]) => k).filter((k) => k !== "today");

/** Pages that need a computer's width and keys. The phone layout leaves them out of its menus. */
export const COMPUTER_ONLY: readonly SidebarKey[] = ["virtual-home"];

/** The pages that get a tab at the bottom of a phone, in order. Everything else is under More. */
export const PHONE_TABS: readonly SidebarKey[] = ["today", "tasks", "calendar", "pages"];

/** The sidebar's sections, without hidden pages, and without a group that has nothing left in it. */
export function sidebarSections(hidden: readonly string[]): SidebarSection[] {
  const byKey = new Map(SIDEBAR_NAV.map((p) => [p[0], p] as const));
  return GROUPS.map(({ title, keys }) => ({
    title,
    pages: keys.filter((k) => k === "today" || !hidden.includes(k)).map((k) => byKey.get(k)!),
  })).filter((s) => s.pages.length > 0);
}

/** Cleans a stored hiddenPages array: known hideable pages only, once each, in sidebar order. */
export function cleanHiddenPages(stored: readonly string[]): SidebarKey[] {
  return HIDEABLE_PAGES.filter((k) => stored.includes(k));
}
