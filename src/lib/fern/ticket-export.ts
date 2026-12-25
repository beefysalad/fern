// A ticket or a whole project as Markdown, to paste or keep somewhere else.
import { PRIORITIES, refOf, SIZES, STATUSES, TYPES, type ProjectView, type TicketDetail, type TicketNoteView } from "./tickets";

const nameIn = (options: { value: string; label: string }[], value: string | null) => options.find((o) => o.value === value)?.label ?? null;
const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();
const day = (at: string) => at.slice(0, 10);

function noteBy(note: TicketNoteView): string {
  if (note.actor === "OWNER") return "Note";
  if (note.actor === "GITHUB") return `Comment by ${note.actorName ?? "a deleted GitHub account"}`;
  return `Note by ${note.actorName ?? "Assistant"}`;
}

/** `level` is how deep its title is. The description is as it was written, whatever headings it has. */
export function ticketMarkdown(t: TicketDetail, level = 1): string {
  const refs = (numbers: number[]) => numbers.map((number) => refOf({ key: t.key, number })).join(", ");
  const head = (deeper: number) => "#".repeat(level + deeper);
  const fields: [string, string | null][] = [
    ["Status", t.wontDo ? "Won't do" : nameIn(STATUSES, t.status)],
    ["Type", nameIn(TYPES, t.type)],
    ["Priority", nameIn(PRIORITIES, t.priority)],
    ["Size", nameIn(SIZES, t.size)],
    ["Epic or parent", t.parent === null ? null : refs([t.parent])],
    ["Labels", t.labels.join(", ")],
    ["Start date", t.startDate],
    ["Due date", t.dueDate],
    ["Blocked by", refs(t.blockedBy)],
    ["Blocks", refs(t.blocks)],
    ["Related to", refs(t.relatesTo)],
    ["Version", t.shipsIn],
    ["Environment", t.environment],
    ["Branch", t.branch],
    ["Pull request", t.prUrl],
    ["GitHub issue", t.issueUrl],
    ["Link", t.linkUrl],
    ["Fern page", t.page && oneLine(t.page.title)],
    ["Created", day(t.createdAt)],
    ["Done", t.doneAt && day(t.doneAt)],
  ];
  return [
    `${head(0)} ${refOf(t)}: ${oneLine(t.title)}`,
    fields.flatMap(([label, value]) => (value ? [`- ${label}: ${value}`] : [])).join("\n"),
    t.leftOff.trim() && `Where I left off: ${t.leftOff.trim()}`,
    t.description.trim(),
    t.subTickets.length > 0 && `${head(1)} Sub-tickets\n\n${t.subTickets.map((s) => `- [${s.status === "DONE" ? "x" : " "}] ${refOf({ key: t.key, number: s.number })} ${oneLine(s.title)}`).join("\n")}`,
    t.notes.length > 0 && [`${head(1)} Notes`, ...t.notes.map((note) => `${noteBy(note)}, ${day(note.createdAt)}\n\n${note.text.trim()}`)].join("\n\n"),
  ].filter(Boolean).join("\n\n");
}

/** Every ticket in the order of its number. */
export function projectMarkdown(project: Pick<ProjectView, "key" | "name" | "description" | "repoUrl">, tickets: TicketDetail[]): string {
  return [
    `# ${oneLine(project.name)} (${project.key})`,
    project.description?.trim(),
    project.repoUrl && `Repository: ${project.repoUrl}`,
    tickets.length ? "" : "No tickets yet.",
    ...tickets.map((t) => ticketMarkdown(t, 2)),
  ].filter(Boolean).join("\n\n") + "\n";
}
