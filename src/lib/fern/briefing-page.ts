import type { BriefingKind, BriefingView } from "./briefing";
import { diffDays, toDbDate } from "./dates";

export type BriefingFilter = "all" | Exclude<BriefingKind, "CUSTOM">;

export function filterBriefings(list: BriefingView[], filter: BriefingFilter): BriefingView[] {
  return filter === "all" ? list : list.filter((b) => b.kind === filter);
}

const RECENT_DAYS = 7;
const isRecent = (b: BriefingView, today: string) => diffDays(b.forDate, today) > -RECENT_DAYS;

/** Newest day first; a day's briefings keep the order they came in (newest written first). */
const newestFirst = (list: BriefingView[]) => [...list].sort((a, b) => (a.forDate < b.forDate ? 1 : a.forDate > b.forDate ? -1 : 0));

/** "This week" is the last 7 days by the briefing's own day, in the user's zone; everything else is "Earlier". */
export function groupByRecency(list: BriefingView[], today: string): { title: "This week" | "Earlier"; items: BriefingView[] }[] {
  const sorted = newestFirst(list);
  const groups = [
    { title: "This week" as const, items: sorted.filter((b) => isRecent(b, today)) },
    { title: "Earlier" as const, items: sorted.filter((b) => !isRecent(b, today)) },
  ];
  return groups.filter((g) => g.items.length > 0);
}

/** The sidebar count. */
export function recentCount(list: BriefingView[], today: string): number {
  return list.filter((b) => isRecent(b, today)).length;
}

/** "Wed, Dec 9" for a plain YYYY-MM-DD day. */
export function briefingDayLabel(forDate: string): string {
  return toDbDate(forDate).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" });
}
