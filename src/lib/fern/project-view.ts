// What the Projects page, form and navigation work out from projects, kept apart so it can be tested.
import { projectInputSchema, suggestKey, type ProjectInput, type ProjectView } from "./tickets";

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
