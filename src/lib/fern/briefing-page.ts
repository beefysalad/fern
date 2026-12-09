import { type BriefingKind, type BriefingView } from "./briefing";
import { diffDays, toDbDate } from "./dates";

export type BriefingFilter = "all" | Exclude<BriefingKind, "CUSTOM">;

export function filterBriefings(list: BriefingView[], filter: BriefingFilter): BriefingView[] {
  return filter === "all" ? list : list.filter((b) => b.kind === filter);
}

const RECENT_DAYS = 7;
const isRecent = (b: BriefingView, today: string) => diffDays(b.forDate, today) > -RECENT_DAYS;

/** The sidebar count: a rolling last 7 days, unlike the calendar-week grouping. */
export function recentCount(list: BriefingView[], today: string): number {
  return list.filter((b) => isRecent(b, today)).length;
}

/** "Wed, Dec 9" for a plain YYYY-MM-DD day. */
export function briefingDayLabel(forDate: string): string {
  return toDbDate(forDate).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" });
}

/** How many "needs you" items are still open (not handled, not added as a task), and the words for it. */
export function needsSummary(b: BriefingView): { left: number; total: number; text: string } {
  const dealt = new Set([...b.handledItems, ...b.taskedItems]);
  const needs = b.sections.filter((s) => s.group === "needs").flatMap((s) => s.items);
  const left = needs.filter((i) => !dealt.has(i.id)).length;
  const total = needs.length;
  const text = total === 0 ? "Nothing needs you" : left === 0 ? "All handled" : left === 1 ? "1 item needs you" : `${left} items need you`;
  return { left, total, text };
}

/** Items you have dealt with (handled or added as a task) drop to the bottom; the order within each part is kept. */
export function sinkDealtWith<T extends { id: string }>(items: T[], dealt: ReadonlySet<string>): T[] {
  return [...items.filter((i) => !dealt.has(i.id)), ...items.filter((i) => dealt.has(i.id))];
}
