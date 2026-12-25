// What the import page shows for each issue, and what was changed there before importing.
import { labelsOf, statusOf, titleOf, typeOf, type IssueRow } from "./github-issues";
import { bulkEdit, type Edit } from "./list-view";
import { TICKET_LIMITS, withLabel, type TicketCard } from "./tickets";

export type Choice = Pick<TicketCard, "status" | "wontDo" | "type" | "priority" | "labels">;
export type Choices = Record<string, Choice>;
export type Show = "open" | "closed" | "all";

/** The ticket an issue would become, so that it can be shown and changed like one. Its id is the issue's number. */
export function issueCard(issue: IssueRow, keepPrefix: boolean, choice?: Choice): TicketCard {
  return {
    id: String(issue.number), key: "", number: issue.number, title: titleOf(issue.title, keepPrefix), priority: null,
    type: typeOf(issue), labels: labelsOf(issue.labels).labels, ...statusOf(issue), ...choice,
    size: null, parent: null, startDate: null, dueDate: null, shipsIn: null, environment: null, branch: null, prUrl: null, issueUrl: null, linkUrl: null, pageId: null,
    blockedBy: [], relatesTo: [], waitsOn: [], leftOff: "", showOnToday: false, doneAt: null, createdAt: issue.createdAt, updatedAt: issue.createdAt,
    steps: null, color: null, noteCount: issue.comments,
  };
}

const choiceOf = ({ status, wontDo, type, priority, labels }: TicketCard): Choice => ({ status, wontDo, type, priority, labels });

/** One edit to some issues; `message` when it does not fit and nothing was changed. */
export function choose(choices: Choices, cards: TicketCard[], edit: Edit): { choices: Choices; message: string | null } {
  const next = { ...choices };
  for (const change of bulkEdit(cards, edit).changes) {
    const card = cards.find((c) => c.id === change.id)!;
    next[card.id] = { ...choiceOf(card), ...change.patch as Partial<Choice>, ...(change.label && { labels: withLabel(card.labels, change.label) }), ...(change.move && { status: change.move.status, wontDo: change.move.wontDo ?? false }) };
    if (next[card.id].labels.length > TICKET_LIMITS.labels) return { choices, message: `A ticket has at most ${TICKET_LIMITS.labels} labels` };
    if (next[card.id].labels.some((label) => label.length > TICKET_LIMITS.label)) return { choices, message: `A label is at most ${TICKET_LIMITS.label} characters` };
  }
  return { choices: next, message: null };
}

export const toImport = (card: TicketCard) => ({ number: card.number, ...choiceOf(card) });

/** By number (with or without #), title, label or author. */
export function findIssues(issues: IssueRow[], show: Show, query: string): IssueRow[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return issues.filter((issue) => {
    if (show !== "all" && issue.closed !== (show === "closed")) return false;
    const text = [`#${issue.number}`, issue.title, issue.author ?? "", ...issue.labels].join("\n").toLowerCase();
    return words.every((word) => text.includes(word));
  });
}
