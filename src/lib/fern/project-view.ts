// What the Projects page, form and navigation work out from projects, kept apart so it can be tested.
import { addDays, diffDays } from "./dates";
import { projectInputSchema, suggestKey, type DueTicket, type ProjectInput, type ProjectView } from "./tickets";

/** The short code in the form: suggested from the name until it is typed by hand, and then left as typed. */
export const shownKey = (name: string, typed?: string): string =>
  typed === undefined ? suggestKey(name) : typed.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 5);

export type ProjectField = "name" | "key" | "color" | "description" | "repoUrl";

const FIELD_WORDS: [string, ProjectField][] = [
  ["short code", "key"], ["A name ", "name"], ["project colors", "color"], ["A description ", "description"], ["A repository link ", "repoUrl"],
];

/** Which field the server's sentence is about; null when it is about none of them. */
export const problemField = (message: string): ProjectField | null => FIELD_WORDS.find(([words]) => message.includes(words))?.[1] ?? null;

/** The code of the project an address is inside, in capitals as codes are stored. */
export function openProjectKey(pathname: string): string | undefined {
  const [, area, key] = pathname.split("/");
  return area === "projects" ? key?.toUpperCase() : undefined;
}

const PAGE_ORDER: ProjectField[] = ["name", "key", "color", "description", "repoUrl"];

/** What to say about a new project before sending it: the first thing wrong reading down the form, which is not the schema's order. */
export function firstProblem(input: ProjectInput): string | null {
  const issues = projectInputSchema.safeParse(input).error?.issues ?? [];
  const place = (path: PropertyKey[]) => PAGE_ORDER.indexOf(path[0] as ProjectField);
  return [...issues].sort((a, b) => place(a.path) - place(b.path))[0]?.message ?? null;
}

export type NavProject = Pick<ProjectView, "key" | "name" | "color" | "open">;

/** The active projects for the sidebar and phone menu, and the Projects count: tickets in Doing, blank at zero. */
export function navProjects(projects: ProjectView[]): { list: NavProject[]; count: number | "" } {
  const active = projects.filter((p) => !p.parked);
  return {
    list: active.map(({ key, name, color, open }) => ({ key, name, color, open })),
    count: active.reduce((sum, p) => sum + p.doing, 0) || "",
  };
}

export type ProjectSort = "recent" | "name" | "due" | "open";
export const PROJECT_SORTS: { value: ProjectSort; label: string }[] = [
  { value: "recent", label: "Last activity" }, { value: "name", label: "Name" }, { value: "due", label: "Next due" }, { value: "open", label: "Open tickets" },
];

/** The due date to act on first, a late one included. */
const firstDue = (p: ProjectView) => p.due[0]?.dueDate ?? p.nextDue?.dueDate ?? "9999";

export function sortProjects(projects: ProjectView[], by: ProjectSort): ProjectView[] {
  const order: Record<ProjectSort, (a: ProjectView, b: ProjectView) => number> = {
    recent: (a, b) => b.lastActivity.localeCompare(a.lastActivity),
    name: (a, b) => a.name.localeCompare(b.name),
    due: (a, b) => firstDue(a).localeCompare(firstDue(b)),
    open: (a, b) => b.open - a.open,
  };
  return [...projects].sort(order[by]);
}

export function findProjects(projects: ProjectView[], query: string): ProjectView[] {
  const q = query.trim().toLowerCase();
  return projects.filter((p) => [p.name, p.key, p.repoUrl ?? ""].some((text) => text.toLowerCase().includes(q)));
}

export const dueAcross = (projects: ProjectView[]): (DueTicket & { key: string })[] =>
  projects.filter((p) => !p.parked).flatMap((p) => p.due.map((t) => ({ ...t, key: p.key }))).sort((a, b) => a.dueDate.localeCompare(b.dueDate));

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function dayName(day: string, today: string): string {
  const near = [-1, 0, 1].findIndex((n) => addDays(today, n) === day);
  if (near >= 0) return ["Yesterday", "Today", "Tomorrow"][near];
  const [year, month, date] = day.split("-").map(Number);
  return `${MONTHS[month - 1]} ${date}` + (Math.abs(diffDays(day, today)) > 200 ? `, ${year}` : "");
}

/** Late, or close enough to think about. */
export const dueTone = (day: string, today: string): "bad" | "warn" | "" => (day < today ? "bad" : day <= addDays(today, 2) ? "warn" : "");

export function timeAgo(at: string, now = Date.now()): string {
  const minutes = Math.floor((now - Date.parse(at)) / 60_000);
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes}m ago`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)}h ago`;
  if (minutes < 43_200) return `${Math.floor(minutes / 1440)}d ago`;
  const date = new Date(at);
  return `${MONTHS[date.getMonth()]} ${date.getDate()}`;
}

/** "owner/repo", as short as it can be said. */
export const repoName = (url: string): string => url.replace(/^https?:\/\/(www\.)?github\.com\//, "").replace(/(\.git)?\/?$/, "");
