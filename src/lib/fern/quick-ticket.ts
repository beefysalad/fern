// A ticket written as one line, such as "fern bug: undo gets stuck". No dates are read out of it.
import { TICKET_LIMITS, type TicketType } from "./tickets";

export type QuickTicket = { key: string; projectId: string; projectName: string; type: TicketType; title: string };

/** `projects` are the active ones. The line starts with a key or a full name, then a type and a colon. */
export function parseQuickTicket(text: string, projects: { key: string; id: string; name: string }[]): QuickTicket | null {
  const line = text.trim();
  // Every key is tried before any name, so a key wins over another project's name.
  const starts = [...projects.map((p) => [p.key, p] as const), ...projects.map((p) => [p.name, p] as const)];
  for (const [start, project] of starts) {
    if (line.slice(0, start.length).toLowerCase() !== start.toLowerCase()) continue;
    const rest = line.slice(start.length);
    const match = /^\s+(bug|feature|idea|chore):/i.exec(rest);
    if (!match) continue;
    const title = rest.slice(match[0].length).trim();
    if (!title || title.length > TICKET_LIMITS.title) return null;
    return { key: project.key, projectId: project.id, projectName: project.name, type: match[1].toUpperCase() as TicketType, title };
  }
  return null;
}
