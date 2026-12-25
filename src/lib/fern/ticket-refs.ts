// Ticket codes and issue numbers in a text, such as FERN-12 and #185, as links. The text itself is never changed.
import { issueNumber, parseRef, type TicketCard, type TicketRef } from "./tickets";

export type Refs = {
  /** The codes of the person's projects. Anything else that looks like one, such as UTF-8, is a word. */
  keys: string[];
  repoUrl: string | null;
  /** The tickets that were GitHub issues, by their issue's number. */
  issues: Map<number, TicketRef>;
};

const REF = /([A-Z]{2,5}-[1-9]\d*)|#([1-9]\d*)/g;
const hrefOf = (t: TicketRef) => `/projects/${t.key}/${t.number}`;

/** `owner/name` in lower case, of a repository or of something in it. */
const repoOf = (url: string | null): string | null =>
  /^https:\/\/github\.com\/([^/\s?#]+\/[^/\s?#]+?)(?:\.git)?(?:[/?#].*)?$/i.exec(url ?? "")?.[1] ?? null;

export function linkRefs(text: string, { keys, repoUrl, issues }: Refs): ({ text: string } | { text: string; href: string })[] {
  const repo = repoOf(repoUrl);
  const parts: ({ text: string } | { text: string; href: string })[] = [];
  let from = 0;
  for (const match of text.matchAll(REF)) {
    const [whole, code, issue] = match;
    const end = match.index + whole.length;
    // Part of a longer word, a path or an address.
    if (/[\w#&/-]/.test(text[match.index - 1] ?? "") || /^(?:\w|-\w)/.test(text.slice(end, end + 2))) continue;
    const ticket = code ? parseRef(code) : issues.get(Number(issue));
    const href = ticket ? (!code || keys.includes(ticket.key) ? hrefOf(ticket) : null) : issue && repo ? `https://github.com/${repo}/issues/${issue}` : null;
    if (!href) continue;
    if (match.index > from) parts.push({ text: text.slice(from, match.index) });
    parts.push({ text: whole, href });
    from = end;
  }
  if (from < text.length) parts.push({ text: text.slice(from) });
  return parts;
}

/** What the texts of one project's tickets can name. A ticket that is a GitHub issue means the numbers of that issue's repository. */
export function refsFor(projects: { key: string }[], repoUrl: string | null, tickets: Pick<TicketCard, "key" | "number" | "issueUrl">[], issueOf: string | null = null): Refs {
  const source = repoOf(issueOf);
  const repo = (source ?? repoOf(repoUrl))?.toLowerCase();
  const issues = new Map<number, TicketRef>();
  for (const { key, number, issueUrl } of tickets) {
    const issue = issueUrl && issueNumber(issueUrl);
    if (issue && (!repo || repoOf(issueUrl)?.toLowerCase() === repo)) issues.set(issue, { key, number });
  }
  return { keys: projects.map((p) => p.key), repoUrl: source ? `https://github.com/${source}` : repoUrl, issues };
}
