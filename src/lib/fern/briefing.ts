import { z } from "zod";
import { addDays, diffDays, todayIn, toDbDate } from "@/lib/fern/dates";

export const BRIEFING_LIMITS = {
  title: 120, summary: 600, sections: 8, heading: 60, items: 20, itemText: 300,
  source: 30, url: 500, sources: 10, bytes: 60 * 1024, perUser: 50, keepDays: 30,
} as const;

export const BRIEFING_KINDS = ["DAILY", "WEEKLY", "CUSTOM"] as const;
export type BriefingKind = (typeof BRIEFING_KINDS)[number];
export const BRIEFING_GROUPS = ["needs", "waiting", "done", "other"] as const;
export type BriefingGroup = (typeof BRIEFING_GROUPS)[number];

/** priority 1 is the most important; when is the day the source message is from (YYYY-MM-DD). */
export type BriefingItem = { id: string; text: string; source?: string; url?: string; priority?: 1 | 2 | 3; when?: string };
export type BriefingSection = { id: string; heading: string; group: BriefingGroup; items: BriefingItem[] };
export type BriefingView = {
  id: string; kind: BriefingKind; forDate: string; title: string; summary: string;
  sections: BriefingSection[]; sources: string[]; dismissed: boolean; dismissedAt: string | null; taskedItems: string[]; handledItems: string[];
  createdAt: string; updatedAt: string;
};

// Control characters except tab and newline, plus zero-width, line/paragraph separators, bidi controls, soft hyphen,
// variation selectors and the tag block (used to smuggle invisible text).
const STRIPPED = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u00AD\u061C\u180E\u200B-\u200F\u2028-\u202E\u2060-\u206F\uFE00-\uFE0F\uFEFF\u{E0000}-\u{E007F}]/gu;

/** Text from an assistant is untrusted: drop characters that hide or reorder content, then trim. */
export function cleanText(value: string): string {
  return value.replace(STRIPPED, "").trim();
}

/** For single-line fields: as cleanText, with every run of whitespace (newlines and tabs too) collapsed to one space. */
export function cleanLine(value: string): string {
  return cleanText(value).replace(/\s+/g, " ");
}

/** A link is shown only when it is https, has no credentials and is short enough. */
export function safeLink(url: string): { href: string; host: string } | null {
  if (url.length > BRIEFING_LIMITS.url) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" || parsed.username || parsed.password || !parsed.hostname) return null;
    return { href: parsed.href, host: parsed.hostname };
  } catch {
    return null;
  }
}

/** The Monday of the week containing the date (a Sunday belongs to the week before it). */
export function mondayOf(ymd: string): string {
  const day = toDbDate(ymd).getUTCDay();
  return addDays(ymd, -((day + 6) % 7));
}

export function slotFor(kind: BriefingKind, forDate: string, uid: string = crypto.randomUUID()): string {
  if (kind === "DAILY") return `daily:${forDate}`;
  if (kind === "WEEKLY") return `weekly:${mondayOf(forDate)}`;
  return `custom:${uid}`;
}

const text = (max: number, what: string, clean: (value: string) => string = cleanLine) => z.string().transform(clean).pipe(
  z.string().min(1, `${what} must not be empty`).max(max, `${what} must be at most ${max} characters`),
);
const urlSchema = z.string().transform((value) => value.trim()).refine(
  (value) => safeLink(value) !== null, `Link must be https, without credentials, at most ${BRIEFING_LIMITS.url} characters`,
);
const dayText = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD").refine((value) => {
  try { return toDbDate(value) instanceof Date; } catch { return false; }
}, "Date is not a real day");
const itemSchema = z.object({
  text: text(BRIEFING_LIMITS.itemText, "Item text"),
  source: text(BRIEFING_LIMITS.source, "Item source").optional(),
  url: urlSchema.optional(),
  priority: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional(),
  when: dayText.optional(),
}).strict();
const sectionSchema = z.object({
  heading: text(BRIEFING_LIMITS.heading, "Heading"),
  group: z.enum(BRIEFING_GROUPS),
  items: z.array(itemSchema).max(BRIEFING_LIMITS.items, `A section holds at most ${BRIEFING_LIMITS.items} items`),
}).strict();

export const briefingInputSchema = z.object({
  kind: z.enum(BRIEFING_KINDS),
  forDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD").refine((value) => {
    try { return toDbDate(value) instanceof Date; } catch { return false; }
  }, "Date is not a real day").optional(),
  title: text(BRIEFING_LIMITS.title, "Title"),
  summary: text(BRIEFING_LIMITS.summary, "Summary", cleanText),
  sections: z.array(sectionSchema).max(BRIEFING_LIMITS.sections, `A briefing holds at most ${BRIEFING_LIMITS.sections} sections`),
  sources: z.array(text(BRIEFING_LIMITS.source, "Source")).max(BRIEFING_LIMITS.sources, `At most ${BRIEFING_LIMITS.sources} sources`),
}).strict().refine(
  (input) => new TextEncoder().encode(JSON.stringify(input)).length <= BRIEFING_LIMITS.bytes,
  `A briefing must be at most ${BRIEFING_LIMITS.bytes / 1024} KB`,
);

export type BriefingInput = {
  kind: BriefingKind; forDate?: string; title: string; summary: string;
  sections: { heading: string; group: BriefingGroup; items: { text: string; source?: string; url?: string; priority?: 1 | 2 | 3; when?: string }[] }[];
  sources: string[];
};

const DAILY_STALE_DAYS = 3;

/** Today's daily is fresh; failing that, the newest daily from the last 3 days is stale. Weekly and custom never show on Today. */
export function pickBriefing(list: BriefingView[], today: string): { briefing: BriefingView; stale: boolean } | null {
  const dailies = list.filter((b) => b.kind === "DAILY" && b.forDate <= today);
  const fresh = dailies.find((b) => b.forDate === today);
  if (fresh) return { briefing: fresh, stale: false };
  const newest = dailies.reduce<BriefingView | null>((best, b) => (!best || b.forDate > best.forDate ? b : best), null);
  return newest && diffDays(newest.forDate, today) >= -DAILY_STALE_DAYS ? { briefing: newest, stale: true } : null;
}

/** Today invites a first briefing only when an assistant is connected and none has arrived yet. */
export function showEmptyBriefing(assistantConnected: boolean, hasAny: boolean): boolean {
  return assistantConnected && !hasAny;
}

export type GroupedItem = BriefingItem & { heading: string; group: BriefingGroup };

/** "Needs you" items come first; everything else sits behind Show more, in group order. */
export function groupBriefingItems(briefing: BriefingView): { needs: GroupedItem[]; more: GroupedItem[] } {
  const ordered = [...briefing.sections].sort((a, b) => BRIEFING_GROUPS.indexOf(a.group) - BRIEFING_GROUPS.indexOf(b.group));
  const items = ordered.flatMap((s) => s.items.map((item) => ({ ...item, heading: s.heading, group: s.group })));
  return { needs: items.filter((i) => i.group === "needs"), more: items.filter((i) => i.group !== "needs") };
}

/** The Today card stays short: a few "Needs you" items, with the rest on the Briefings page. */
export const TODAY_ITEM_LIMIT = 3;

export function todayItems(briefing: BriefingView, limit = TODAY_ITEM_LIMIT): { shown: GroupedItem[]; needs: number; total: number } {
  const { needs, more } = groupBriefingItems(briefing);
  // Items already made into tasks or marked handled are dealt with, so Today stops showing them.
  const dealt = new Set([...briefing.handledItems, ...briefing.taskedItems]);
  const open = needs.filter((item) => !dealt.has(item.id));
  // Priority 1 first, then 2, 3 and unranked; items of the same rank keep the order the assistant wrote them in.
  const ranked = open.map((item, i) => ({ item, i })).sort((a, b) => ((a.item.priority ?? 4) - (b.item.priority ?? 4)) || a.i - b.i).map((r) => r.item);
  return { shown: ranked.slice(0, limit), needs: open.length, total: open.length + more.length };
}

/** An item's date as a short label: "today", "yesterday", a weekday inside the last week, otherwise "Dec 3". */
export function itemAge(when: string, today: string): string {
  const days = diffDays(when, today);
  if (days === 0) return "today";
  if (days === -1) return "yesterday";
  const opts: Intl.DateTimeFormatOptions = days > -7 && days < 0 ? { weekday: "short" } : { month: "short", day: "numeric" };
  return toDbDate(when).toLocaleDateString("en-US", { timeZone: "UTC", ...opts });
}

/** The first item date that is after today, if any. An assistant cannot know the future, so such a briefing is refused. */
export function firstFutureItemDate(sections: { items: { when?: string }[] }[], today: string): string | null {
  for (const section of sections) for (const item of section.items) if (item.when && diffDays(item.when, today) > 0) return item.when;
  return null;
}

/** "Hide for today" lasts the day it was pressed, in the person's time zone. */
export function hiddenToday(b: Pick<BriefingView, "dismissedAt">, today: string, timeZone: string): boolean {
  return b.dismissedAt !== null && todayIn(timeZone, new Date(b.dismissedAt)) === today;
}

const LONG_DAY: Intl.DateTimeFormatOptions = { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC" };
const SHORT_DAY: Intl.DateTimeFormatOptions = { month: "short", day: "numeric", timeZone: "UTC" };

/** Tells the assistant what day it is for the person, so "today" and "the last 7 days" are not guesses. */
export function promptDateLine(kind: "DAILY" | "WEEKLY", today: string, timeZone: string): string {
  const long = toDbDate(today).toLocaleDateString("en-US", LONG_DAY);
  const head = `Today is ${long} in my time zone (${timeZone}). `;
  if (kind === "DAILY") return head;
  const from = toDbDate(addDays(today, -6)).toLocaleDateString("en-US", SHORT_DAY);
  const to = toDbDate(today).toLocaleDateString("en-US", SHORT_DAY);
  return `${head}The last 7 days run from ${from} to ${to}. `;
}

/** The Today card shrinks to one slim row when nothing needs the person, or when the briefing is two or more days old. */
export function briefingIsQuiet(needs: number, daysOld: number): boolean {
  return needs === 0 || daysOld >= 2;
}

export const BRIEFINGS_PAGE_TITLE = "Briefings";

/** "John Patrick Ryan Mandal" is greeted as John; a blank name gets no greeting. */
export function firstNameOf(name: string | null | undefined): string {
  return (name ?? "").trim().split(/\s+/)[0] ?? "";
}

/** The apps a briefing drew on, once each: "Slack #a, Slack #b, Fern sleep" reads as Slack, Fern. */
export function briefingApps(sources: string[]): string[] {
  const apps: string[] = [];
  for (const source of sources) {
    const app = source.trim().split(/[\s#]/)[0];
    if (app && !apps.includes(app)) apps.push(app);
  }
  return apps;
}

const TASK_TITLE_MAX = 200;

/** A task from an item: long text is cut at a word boundary for the title and kept whole in the description. */
export function taskFromItem(item: BriefingItem): { title: string; description?: string } {
  if (item.text.length <= TASK_TITLE_MAX) return { title: item.text };
  const head = item.text.slice(0, TASK_TITLE_MAX + 1);
  // Cutting at the 201st character being a space keeps a whole word; otherwise back up to the last space.
  const space = head.lastIndexOf(" ");
  let cut = TASK_TITLE_MAX;
  // Never end on the first half of a surrogate pair.
  if (/[\uD800-\uDBFF]/.test(head[cut - 1])) cut--;
  const title = (space > 0 ? head.slice(0, space) : head.slice(0, cut)).trimEnd();
  return { title, description: item.text };
}

// The page reader (markdown-blocks.ts) has no backslash escapes, so a backslash would show. Instead the four characters
// it acts on inside a line are shown as look-alikes, and everything else (parentheses, underscores, pipes, #, >) is
// literal there already.
const LOOKALIKE: Record<string, string> = { "*": "\u2217", "`": "\u02CB", "[": "\uFF3B", "]": "\uFF3D" };
const plainMd = (value: string) => value.replace(/[*`[\]]/g, (c) => LOOKALIKE[c]);
// A line that starts like a list item, heading or fence would become one; a zero-width space in front keeps it a paragraph.
const plainLine = (line: string) => (/^\s*(?:[-*+#]|\d+[.)]|`)/.test(line) ? `\u200B${plainMd(line)}` : plainMd(line));
// A heading's closing run of hashes is trimmed by the reader, so a heading that ends in one gets a zero-width space after it.
const plainHeading = (value: string) => (value.endsWith("#") ? `${plainMd(value)}\u200B` : plainMd(value));

/**
 * Page body for a briefing. Briefing text is untrusted, so it is written as plain text: no links, emphasis, headings or
 * lists come from it (the only structure is the generated headings and bullets). Links are written as plain text.
 */
export function briefingToMarkdown(b: BriefingView): string {
  // Each summary line is its own paragraph, so a line cannot join or imitate the structure around it.
  const lines = b.summary.split("\n").map((l) => l.trim()).filter(Boolean).map(plainLine).join("\n\n").split("\n");
  const ordered = [...b.sections].sort((x, y) => BRIEFING_GROUPS.indexOf(x.group) - BRIEFING_GROUPS.indexOf(y.group));
  for (const section of ordered) {
    lines.push("", `## ${plainHeading(section.heading)}`, "");
    for (const item of section.items) {
      const link = item.url ? safeLink(item.url) : null;
      const parts = [plainMd(item.text), item.source ? plainMd(item.source) : "", item.when ?? "", link ? plainMd(link.href) : ""];
      lines.push(`- ${parts.filter(Boolean).join(" \u2014 ")}`);
    }
  }
  if (b.sources.length) lines.push("", `Sources: ${b.sources.map(plainMd).join(", ")}`);
  return lines.join("\n");
}

/** "8:12 am" for today, "yesterday", otherwise a short date, all in the user's time zone. */
export function briefingAge(updatedAt: string, now: Date, timeZone: string): string {
  const at = new Date(updatedAt);
  const day = todayIn(timeZone, at);
  const today = todayIn(timeZone, now);
  if (day === today) {
    const time = new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "2-digit", hour12: true }).format(at);
    return time.replace(/\s/g, " ").toLowerCase();
  }
  if (diffDays(day, today) === -1) return "yesterday";
  return new Intl.DateTimeFormat("en-US", { timeZone, month: "short", day: "numeric" }).format(at);
}
