import "server-only";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { db } from "@/lib/db";
import { IMPORT_LIMIT, isRepoName, issueId, labelsOf, notesOf, textOf, titleOf, type IssueRow, type RepoRow } from "@/lib/fern/github-issues";
import { RefusedError } from "@/lib/fern/refused";
import { bulkFieldsSchema, projectInputSchema, statusSchema, TICKET_LIMITS, WONT_DO_MESSAGE, type TicketName, type TicketStatus } from "@/lib/fern/tickets";
import { inTurns, openGithub, readAs, repoPath, type Github } from "./github";
import { addProject } from "./projects";
import { namesSchema } from "./ticket-bulk";
import { lockProject, ProjectNotFoundError, STEP } from "./ticket-order";

const LIST_PAGES = 10;
const COMMENT_PAGES = 5;

const person = z.object({ login: z.string(), type: z.string().optional() }).nullish();
const issueSchema = z.object({
  number: z.int().positive(), title: z.string(), body: z.string().nullish(), state: z.string(), state_reason: z.string().nullish(),
  html_url: z.string(), closed_at: z.iso.datetime().nullish(), created_at: z.iso.datetime(), comments: z.number(), user: person,
  type: z.object({ name: z.string() }).nullish(), labels: z.array(z.union([z.string(), z.object({ name: z.string().nullish() })])),
  // Only a pull request has this. GitHub lists them as issues.
  pull_request: z.unknown().optional(),
});
type Issue = z.infer<typeof issueSchema>;
const commentSchema = z.object({ body: z.string().nullish(), created_at: z.iso.datetime(), user: person });

const repoSchema = z.object({ full_name: z.string(), private: z.boolean(), archived: z.boolean().default(false), has_issues: z.boolean().default(true), pushed_at: z.string().nullish() });

const isTooLong = (issue: Issue) => textOf(issue.body).length > TICKET_LIMITS.description;
const toRow = (issue: Issue): IssueRow => ({
  number: issue.number, title: issue.title, closed: issue.state === "closed", notDone: issue.state_reason === "not_planned" || issue.state_reason === "duplicate",
  kind: issue.type?.name ?? null, labels: issue.labels.map((l) => (typeof l === "string" ? l : l.name ?? "")).filter(Boolean),
  author: issue.user?.login ?? null, comments: issue.comments, createdAt: issue.created_at, tooLong: isTooLong(issue),
});

/** Every repository both this person and the app can see, the latest changed first. */
export async function listRepos(userId: string): Promise<RepoRow[]> {
  const github = await openGithub(userId);
  const within = (key: string) => (body: unknown) => (body as Record<string, unknown>)?.[key];
  const { items } = await github.all("/user/installations", 2, within("installations"));
  const installations = readAs(z.array(z.object({ id: z.number(), suspended_at: z.string().nullish() })), items).filter((i) => !i.suspended_at);
  const found = await inTurns(installations, ({ id }) => github.all(`/user/installations/${id}/repositories`, LIST_PAGES, within("repositories")));
  return readAs(z.array(repoSchema), found.flatMap((f) => f.items))
    .filter((r) => r.has_issues && isRepoName(r.full_name))
    .sort((a, b) => (b.pushed_at ?? "").localeCompare(a.pushed_at ?? ""))
    .map((r) => ({ name: r.full_name, private: r.private, archived: r.archived }));
}

/** The latest issues of a repository, newest first. `more` says it has older ones that are not in the list. */
export async function listIssues(userId: string, repo: string): Promise<{ issues: IssueRow[]; more: boolean }> {
  const path = repoPath(repo);
  const { items, more } = await (await openGithub(userId)).all(`${path}/issues?state=all`, LIST_PAGES);
  const seen = new Map(readAs(z.array(issueSchema), items).filter((i) => !i.pull_request).map((i) => [i.number, toRow(i)]));
  return { issues: [...seen.values()], more };
}

const { type, priority, labels } = bulkFieldsSchema.shape;
const choiceSchema = z.object({
  number: z.int().positive(), status: statusSchema, wontDo: z.boolean(), priority: priority.unwrap(), labels: labels.unwrap(),
  type: type.unwrap().refine((value) => value !== "EPIC", "An issue cannot become an epic"),
}).refine((choice) => !choice.wontDo || choice.status === "DONE", WONT_DO_MESSAGE);
export const importSchema = z.object({
  repo: z.string().refine(isRepoName, "That is not a repository"),
  comments: z.boolean(), keepPrefix: z.boolean(),
  /** A project that is there, or one to make. */
  into: z.union([z.object({ key: z.string().regex(TICKET_LIMITS.key), id: z.string().max(100) }), z.object({ create: projectInputSchema })]),
  issues: z.array(choiceSchema).min(1, "Pick an issue first").max(IMPORT_LIMIT, `At most ${IMPORT_LIMIT} issues at once`)
    .refine((issues) => new Set(issues.map((i) => i.number)).size === issues.length, "An issue is there twice"),
});
export type ImportInput = z.input<typeof importSchema>;
export type ImportResult = {
  key: string; tickets: (TicketName & { title: string })[];
  /** Picked, but in the project already. */
  skipped: number;
  /** Titles made shorter, and issues with more comments than are brought over. */
  shortened: number; cutComments: number;
  /** Labels a ticket has no room for. */
  droppedLabels: number;
  /** When it was written, which tells Undo what has changed since. */
  at: string;
};

type Note = { author: string | null; at: Date; text: string };

async function readIssue(github: Github, repo: string, number: number, withComments: boolean): Promise<{ issue: Issue; notes: Note[]; more: boolean }> {
  const path = repoPath(repo);
  const issue = readAs(issueSchema, await github.one(`${path}/issues/${number}`));
  // GitHub sends on to the new place of an issue that was moved to another repository.
  if (issue.pull_request || issueId(issue.html_url) !== `${repo.toLowerCase()}#${number}`) throw new RefusedError(`#${number} is no longer an issue there. Load the list again.`);
  if (isTooLong(issue)) throw new RefusedError(`The text of #${number} is too long for a ticket`);
  if (!withComments || !issue.comments) return { issue, notes: [], more: false };
  const { items, more } = await github.all(`${path}/issues/${number}/comments`, COMMENT_PAGES);
  // Notes are shown by their time. GitHub's has no milliseconds, so each comes at least one after the note before it.
  let last = 0;
  const notes = readAs(z.array(commentSchema), items).filter((c) => c.user?.type !== "Bot" && !c.user?.login.endsWith("[bot]"))
    .flatMap((c) => notesOf(c.body ?? "").map((text) => {
      last = Math.max(Date.parse(c.created_at), last + 1);
      return { author: c.user?.login ?? null, at: new Date(last), text };
    }));
  return { issue, notes, more };
}

/** Brings issues over as tickets, all of them or none. GitHub is read before anything is locked or written. */
export async function importIssues(userId: string, input: unknown): Promise<ImportResult> {
  const { repo, into, issues: choices, comments, keepPrefix } = importSchema.parse(input);
  if (!("create" in into) && !(await db.project.findFirst({ where: { userId, key: into.key, id: into.id }, select: { id: true } }))) throw new ProjectNotFoundError();
  const github = await openGithub(userId);
  // The oldest gets the lowest number.
  const picked = await inTurns([...choices].sort((a, b) => a.number - b.number), async (choice) => ({ choice, ...await readIssue(github, repo, choice.number, comments) }));

  return db.$transaction(async (tx) => {
    const madeId = "create" in into ? await addProject(tx, userId, into.create) : into.id;
    const project = await lockProject(tx, userId, "create" in into ? into.create.key : into.key, madeId);
    const stored = await tx.ticket.findMany({ where: { userId, projectId: project.id, deletedAt: null, issueUrl: { not: null } }, select: { issueUrl: true } });
    const known = new Set(stored.map((t) => issueId(t.issueUrl)));
    const fresh = picked.filter(({ issue }) => !known.has(issueId(issue.html_url)));
    const at = new Date();
    const result = {
      key: project.key, at: at.toISOString(), skipped: picked.length - fresh.length, cutComments: fresh.filter((f) => f.more).length,
      droppedLabels: fresh.reduce((sum, { issue }) => sum + labelsOf(toRow(issue).labels).dropped, 0),
      shortened: fresh.filter(({ issue }) => titleOf(issue.title, keepPrefix).endsWith("…") && !issue.title.trim().endsWith("…")).length,
    };
    if (!fresh.length) return { ...result, tickets: [] };

    const tops = await tx.ticket.groupBy({ by: ["status"], where: { projectId: project.id, deletedAt: null }, _min: { position: true } });
    const top = new Map<TicketStatus, number>(tops.map((t) => [t.status, t._min.position ?? 0]));
    const above = (status: TicketStatus) => {
      const position = (top.get(status) ?? STEP) - STEP;
      top.set(status, position);
      return position;
    };
    const rows = fresh.map(({ issue, choice: { status, wontDo, type, priority, labels } }, i) => ({
      status, wontDo, type, priority, labels, id: randomUUID(), userId, projectId: project.id, number: project.nextNumber + i,
      title: titleOf(textOf(issue.title), keepPrefix), description: textOf(issue.body), issueUrl: issue.html_url, position: above(status),
      doneAt: status === "DONE" ? new Date(issue.closed_at ?? at) : null, createdAt: new Date(issue.created_at), updatedAt: at,
    }));
    await tx.ticket.createMany({ data: rows });
    await tx.ticketActivity.createMany({
      data: rows.flatMap(({ id: ticketId }, i) => [
        { ticketId, actor: "OWNER" as const, actorName: null, kind: "HISTORY" as const, text: "Imported from GitHub", createdAt: at },
        ...fresh[i].notes.map((note) => ({ ticketId, actor: "GITHUB" as const, actorName: note.author, kind: "NOTE" as const, text: note.text, createdAt: note.at })),
      ]),
    });
    const { repoUrl } = await tx.project.findUniqueOrThrow({ where: { id: project.id }, select: { repoUrl: true } });
    await tx.project.update({
      where: { id: project.id, userId },
      // With a repository, `#12` in a text leads somewhere, and the next import finds this project.
      data: { nextNumber: { increment: rows.length }, ...(repoUrl ? {} : { repoUrl: `https://github.com/${repo}` }) },
    });
    return { ...result, tickets: rows.map(({ id, number, title }) => ({ id, number, title })) };
  }, { timeout: 30_000, maxWait: 10_000 });
}

/** Takes back an import. A ticket that was changed, noted on or linked since is kept. */
export async function undoImport(userId: string, key: string, input: unknown, importedAt: unknown): Promise<{ removed: number; kept: number }> {
  const names = namesSchema.parse(input);
  const at = new Date(z.iso.datetime({ error: "That is not an import" }).parse(importedAt));
  return db.$transaction(async (tx) => {
    const project = await lockProject(tx, userId, key);
    const { count } = await tx.ticket.updateMany({
      where: {
        userId, projectId: project.id, deletedAt: null, id: { in: names.map((t) => t.id) }, issueUrl: { not: null }, updatedAt: at,
        activity: { some: { text: "Imported from GitHub", createdAt: at }, none: { OR: [{ createdAt: { gt: at } }, { editedAt: { not: null } }] } },
        linksFrom: { none: {} }, linksTo: { none: {} }, children: { none: { deletedAt: null } },
      },
      data: { deletedAt: new Date() },
    });
    return { removed: count, kept: names.length - count };
  });
}

