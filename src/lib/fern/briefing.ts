import { z } from "zod";
import { addDays, toDbDate } from "@/lib/fern/dates";

export const BRIEFING_LIMITS = {
  title: 120, summary: 600, sections: 8, heading: 60, items: 20, itemText: 300,
  source: 30, url: 500, sources: 10, bytes: 60 * 1024, perUser: 50, keepDays: 30,
} as const;

export const BRIEFING_KINDS = ["DAILY", "WEEKLY", "CUSTOM"] as const;
export type BriefingKind = (typeof BRIEFING_KINDS)[number];
export const BRIEFING_GROUPS = ["needs", "waiting", "done", "other"] as const;
export type BriefingGroup = (typeof BRIEFING_GROUPS)[number];

export type BriefingItem = { id: string; text: string; source?: string; url?: string };
export type BriefingSection = { id: string; heading: string; group: BriefingGroup; items: BriefingItem[] };
export type BriefingView = {
  id: string; kind: BriefingKind; forDate: string; title: string; summary: string;
  sections: BriefingSection[]; sources: string[]; dismissed: boolean; taskedItems: string[];
  createdAt: string; updatedAt: string;
};

// Control characters except tab and newline, plus zero-width, line/paragraph separators and bidi controls.
const STRIPPED = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u200B-\u200F\u2028-\u202E\u2060-\u206F\uFEFF]/g;

/** Text from Claude is untrusted: drop characters that hide or reorder content, then trim. */
export function cleanText(value: string): string {
  return value.replace(STRIPPED, "").trim();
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

const text = (max: number, what: string) => z.string().transform(cleanText).pipe(
  z.string().min(1, `${what} must not be empty`).max(max, `${what} must be at most ${max} characters`),
);
const urlSchema = z.string().transform((value) => value.trim()).refine(
  (value) => safeLink(value) !== null, `Link must be https, without credentials, at most ${BRIEFING_LIMITS.url} characters`,
);
const itemSchema = z.object({
  text: text(BRIEFING_LIMITS.itemText, "Item text"),
  source: text(BRIEFING_LIMITS.source, "Item source").optional(),
  url: urlSchema.optional(),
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
  summary: text(BRIEFING_LIMITS.summary, "Summary"),
  sections: z.array(sectionSchema).max(BRIEFING_LIMITS.sections, `A briefing holds at most ${BRIEFING_LIMITS.sections} sections`),
  sources: z.array(text(BRIEFING_LIMITS.source, "Source")).max(BRIEFING_LIMITS.sources, `At most ${BRIEFING_LIMITS.sources} sources`),
}).strict().refine(
  (input) => new TextEncoder().encode(JSON.stringify(input)).length <= BRIEFING_LIMITS.bytes,
  `A briefing must be at most ${BRIEFING_LIMITS.bytes / 1024} KB`,
);

export type BriefingInput = {
  kind: BriefingKind; forDate?: string; title: string; summary: string;
  sections: { heading: string; group: BriefingGroup; items: { text: string; source?: string; url?: string }[] }[];
  sources: string[];
};
