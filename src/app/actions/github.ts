"use server";

import { cookies } from "next/headers";
import { z } from "zod";
import type { IssueRow, RepoRow } from "@/lib/fern/github-issues";
import { answer, keySchema, type Rejected } from "@/server/action-reply";
import { beginConnect, disconnectGithub, githubStatus, STATE_COOKIE, stateCookie, type GithubStatus, type ReturnTo } from "@/server/github";
import { importIssues, listIssues, listRepos, undoImport, type ImportInput, type ImportResult } from "@/server/github-import";
import { requireUser } from "@/server/session";
import type { TicketName } from "@/lib/fern/tickets";

const placeSchema = z.enum(["settings", "import"], { error: "That is not a page to return to" });
const repoSchema = z.string({ error: "That is not a repository" });

export async function fetchGithubStatus(): Promise<{ ok: true; status: GithubStatus } | Rejected> {
  const u = await requireUser();
  return answer(async () => ({ ok: true, status: await githubStatus(u.id) }));
}

/** The address on GitHub to go to. This browser keeps a sealed note until the person is back. */
export async function startGithub(to: ReturnTo): Promise<{ ok: true; url: string } | Rejected> {
  const u = await requireUser();
  return answer(async () => {
    const { url, note, maxAge } = await beginConnect(u.id, placeSchema.parse(to));
    (await cookies()).set(STATE_COOKIE, note, stateCookie(maxAge));
    return { ok: true, url };
  });
}

export async function endGithub(): Promise<{ ok: true } | Rejected> {
  const u = await requireUser();
  return answer(async () => {
    await disconnectGithub(u.id);
    return { ok: true };
  });
}

export async function fetchRepos(): Promise<{ ok: true; repos: RepoRow[] } | Rejected> {
  const u = await requireUser();
  return answer(async () => ({ ok: true, repos: await listRepos(u.id) }));
}

export async function fetchIssues(repo: string): Promise<{ ok: true; issues: IssueRow[]; more: boolean } | Rejected> {
  const u = await requireUser();
  return answer(async () => ({ ok: true, ...await listIssues(u.id, repoSchema.parse(repo)) }));
}

export async function bringIssues(input: ImportInput): Promise<{ ok: true; result: ImportResult } | Rejected> {
  const u = await requireUser();
  return answer(async () => ({ ok: true, result: await importIssues(u.id, input) }));
}

/** `at` is the time the import was made, as it answered. */
export async function takeBackIssues(key: string, tickets: TicketName[], at: string): Promise<{ ok: true; removed: number; kept: number } | Rejected> {
  const u = await requireUser();
  return answer(async () => ({ ok: true, ...await undoImport(u.id, keySchema.parse(key), tickets, at) }));
}
