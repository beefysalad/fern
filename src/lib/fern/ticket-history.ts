// What a ticket's history says when its fields change. Texts are not in it, nor is the linked Fern page: an assistant
// that may not see pages can read the history.
import { issueNumber, PRIORITIES, prNumber, refOf, SIZES, TYPES, type TicketCard } from "./tickets";

export type Tracked = Pick<
  TicketCard,
  "type" | "priority" | "size" | "parent" | "labels" | "startDate" | "dueDate" | "shipsIn" | "environment" | "branch" | "prUrl" | "issueUrl" | "linkUrl"
  | "blockedBy" | "relatesTo"
>;

const day = (ymd: string) => new Date(`${ymd}T00:00:00.000Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const labelOf = (options: { value: string; label: string }[], value: string | null) => options.find((o) => o.value === value)?.label ?? "";
const linkText = (url: string | null, number: (url: string) => number | null) => (url ? `#${number(url)}` : "");

/** One sentence for each field that differs, in the order the page shows them. */
export function historyOf(key: string, before: Tracked, after: Tracked): string[] {
  const ref = (number: number) => refOf({ key, number });
  const values: [string, (t: Tracked) => string][] = [
    ["Type", (t) => labelOf(TYPES, t.type)],
    ["Priority", (t) => labelOf(PRIORITIES, t.priority)],
    ["Size", (t) => labelOf(SIZES, t.size)],
    ["Epic or parent", (t) => (t.parent === null ? "" : ref(t.parent))],
    ["Labels", (t) => t.labels.join(", ")],
    ["Start date", (t) => (t.startDate ? day(t.startDate) : "")],
    ["Due date", (t) => (t.dueDate ? day(t.dueDate) : "")],
    ["Version", (t) => t.shipsIn ?? ""],
    ["Environment", (t) => t.environment ?? ""],
    ["Branch", (t) => t.branch ?? ""],
    ["Pull request", (t) => linkText(t.prUrl, prNumber)],
    ["GitHub issue", (t) => linkText(t.issueUrl, issueNumber)],
    ["Link", (t) => t.linkUrl ?? ""],
  ];
  const lines = values.flatMap(([label, read]) => {
    const [from, to] = [read(before), read(after)];
    if (from === to) return [];
    if (!to) return [`${label} removed`];
    return [from ? `${label} changed from ${from} to ${to}` : `${label} set to ${to}`];
  });
  for (const [label, field] of [["Blocked by", "blockedBy"], ["Related to", "relatesTo"]] as const) {
    lines.push(...after[field].filter((n) => !before[field].includes(n)).map((n) => `${label} ${ref(n)} added`));
    lines.push(...before[field].filter((n) => !after[field].includes(n)).map((n) => `${label} ${ref(n)} removed`));
  }
  return lines;
}
