// How a GitHub issue becomes a ticket. Shared by the import page, which shows it first, and the server, which writes it.
import { hasNul } from "./vault";
import { TICKET_LIMITS, type TicketStatus, type TicketType } from "./tickets";

export const IMPORT_LIMIT = 100;

/** One line of the list to choose from. */
export type IssueRow = {
  number: number; title: string; closed: boolean;
  /** Closed without being done: not planned, or a duplicate. */
  notDone: boolean;
  /** GitHub's own issue type, such as "Bug". */
  kind: string | null;
  labels: string[]; author: string | null; comments: number; createdAt: string;
  /** Its text does not fit in a ticket. */
  tooLong: boolean;
};
export type RepoRow = { name: string; private: boolean; archived: boolean };

/** Exactly owner/name, because it goes into an address. */
export const isRepoName = (name: string): boolean =>
  /^[\w.-]{1,100}\/[\w.-]{1,100}$/.test(name) && !name.split("/").some((part) => /^\.+$/.test(part));

/** "owner/name" of a repository link, in small letters as GitHub ignores case; null for a link to anything else. */
export function repoOf(url: string | null | undefined): string | null {
  const name = /^https?:\/\/(?:www\.)?github\.com\/([^/\s?#]+\/[^/\s?#]+?)(?:\.git)?\/?$/i.exec(url ?? "")?.[1];
  return name && isRepoName(name) ? name.toLowerCase() : null;
}

/** One issue whatever the case of its address, so the same one is not brought over twice. */
export function issueId(url: string | null): string | null {
  const match = /^https:\/\/github\.com\/([^/\s?#]+\/[^/\s?#]+)\/issues\/([1-9]\d*)(?:[/?#]|$)/i.exec(url ?? "");
  return match ? `${match[1].toLowerCase()}#${match[2]}` : null;
}

const TYPE_WORDS = new Map<string, TicketType>(Object.entries({
  bug: "BUG", fix: "BUG", bugfix: "BUG", hotfix: "BUG", defect: "BUG",
  feature: "FEATURE", feat: "FEATURE", enhancement: "FEATURE", "feature request": "FEATURE",
  idea: "IDEA", proposal: "IDEA",
  chore: "CHORE", task: "CHORE", docs: "CHORE", refactor: "CHORE", test: "CHORE", ci: "CHORE", build: "CHORE", perf: "CHORE", maintenance: "CHORE",
} as const));
/** Labels that say more than the type, so they set it and are kept. */
const KEPT = new Set(["docs", "refactor", "test", "ci", "build", "perf", "maintenance"]);

const typeWord = (label: string) => label.trim().toLowerCase().replace(/^(?:type|kind)\s*[:/]\s*/, "").replace(/[-_]/g, " ");

/** What a title says before its real start: "[Bug] ", "feat: " or "fix(board): ". */
export function splitTitle(title: string): { type: TicketType | null; title: string } {
  const match = /^\s*(?:\[([^\]]{1,30})\]\s*:?|([a-z][a-z ]{1,20}?)(?:\([^)]{1,60}\))?!?:)\s*/i.exec(title);
  const type = match ? TYPE_WORDS.get(typeWord(match[1] ?? match[2])) : undefined;
  const rest = match ? title.slice(match[0].length).trim() : "";
  // A title that is only a prefix keeps it.
  return type && rest ? { type, title: rest } : { type: null, title: title.trim() };
}

export function typeOf(issue: Pick<IssueRow, "title" | "kind" | "labels">): TicketType {
  const words = [issue.kind ?? "", ...issue.labels].map((word) => TYPE_WORDS.get(typeWord(word))).filter(Boolean);
  return words[0] ?? splitTitle(issue.title).type ?? "FEATURE";
}

/** The labels a ticket gets, and how many are left out because Fern has no room for them. */
export function labelsOf(names: string[]): { labels: string[]; dropped: number } {
  const wanted = [...new Set(names.map((name) => name.trim()))].filter((name) => {
    const word = typeWord(name);
    return name && word !== "triage" && !(TYPE_WORDS.has(word) && !KEPT.has(word));
  });
  const labels = wanted.filter((name) => name.length <= TICKET_LIMITS.label && !hasNul(name)).slice(0, TICKET_LIMITS.labels);
  return { labels, dropped: wanted.length - labels.length };
}

export const statusOf = (issue: Pick<IssueRow, "closed" | "notDone">): { status: TicketStatus; wontDo: boolean } =>
  ({ status: issue.closed ? "DONE" : "BACKLOG", wontDo: issue.closed && issue.notDone });

/** Cuts at `max` without splitting a character that takes two places. */
function cut(text: string, max: number): string {
  const code = text.charCodeAt(max - 1);
  return text.slice(0, code >= 0xd800 && code <= 0xdbff ? max - 1 : max);
}

/** GitHub allows longer titles than Fern does. */
export function titleOf(title: string, keepPrefix: boolean): string {
  const text = (keepPrefix ? title.trim() : splitTitle(title).title) || "Untitled";
  return text.length <= TICKET_LIMITS.title ? text : `${cut(text, TICKET_LIMITS.title - 1).trimEnd()}…`;
}

/** Text as Fern keeps it: the same words, with the line ends a text box uses and without NUL, which cannot be stored. */
export const textOf = (body: string | null | undefined): string => (body ?? "").replace(/\r\n?/g, "\n").replaceAll("\u0000", "");

/** A comment as one or more notes, cut at the end of a line where there is one. */
export function notesOf(body: string, max: number = TICKET_LIMITS.activity): string[] {
  const notes: string[] = [];
  let rest = textOf(body).trim();
  while (rest.length > max) {
    const part = cut(rest, max);
    const line = part.lastIndexOf("\n");
    const note = line > max / 2 ? part.slice(0, line) : part;
    if (note.trim()) notes.push(note.trimEnd());
    rest = rest.slice(note.length).replace(/^\s*\n/, "").trimEnd();
  }
  return rest.trim() ? [...notes, rest] : notes;
}
