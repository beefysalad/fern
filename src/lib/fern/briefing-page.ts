import { mondayOf, type BriefingKind, type BriefingView } from "./briefing";
import { diffDays, toDbDate } from "./dates";

export type BriefingFilter = "all" | Exclude<BriefingKind, "CUSTOM">;

export function filterBriefings(list: BriefingView[], filter: BriefingFilter): BriefingView[] {
  return filter === "all" ? list : list.filter((b) => b.kind === filter);
}

const RECENT_DAYS = 7;
const isRecent = (b: BriefingView, today: string) => diffDays(b.forDate, today) > -RECENT_DAYS;

/** Newest day first; a day's briefings keep the order they came in (newest written first). */
const newestFirst = (list: BriefingView[]) => [...list].sort((a, b) => (a.forDate < b.forDate ? 1 : a.forDate > b.forDate ? -1 : 0));

/** "This week" is the calendar week from Monday, by the briefing's own day and the user's today; everything else is "Earlier". */
export function groupByRecency(list: BriefingView[], today: string): { title: "This week" | "Earlier"; items: BriefingView[] }[] {
  const sorted = newestFirst(list);
  const monday = mondayOf(today);
  const isThisWeek = (b: BriefingView) => b.forDate >= monday;
  const groups = [
    { title: "This week" as const, items: sorted.filter(isThisWeek) },
    { title: "Earlier" as const, items: sorted.filter((b) => !isThisWeek(b)) },
  ];
  return groups.filter((g) => g.items.length > 0);
}

/** The sidebar count: a rolling last 7 days, unlike the calendar-week grouping. */
export function recentCount(list: BriefingView[], today: string): number {
  return list.filter((b) => isRecent(b, today)).length;
}

/** "Wed, Dec 9" for a plain YYYY-MM-DD day. */
export function briefingDayLabel(forDate: string): string {
  return toDbDate(forDate).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" });
}
