"use client";

import Link from "next/link";
import { useId, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { authClient } from "@/lib/auth-client";
import { repoOf } from "@/lib/fern/github-issues";
import { firstProblem, problemField, shownKey } from "@/lib/fern/project-view";
import { PROJECT_COLORS, TICKET_LIMITS, type ProjectInput, type ProjectView } from "@/lib/fern/tickets";
import type { ImportInput, ImportResult } from "@/server/github-import";
import { useGithub, useGithubReturn, useImport, useIssues, useRepos } from "../../hooks/github";
import { useProjects } from "../../hooks/projects";
import { ticketsQuery } from "../../hooks/tickets";
import { Icon } from "../../icon";
import { GithubConnection } from "../github-connection";
import { PageHeader } from "../shared";
import { IssuePicker } from "./issue-picker";
import { PickList } from "./pick-list";
import { ProjectBadge } from "./ticket-marks";
import "./projects.css";
import "./import.css";

const NEW = "new";
const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

export function ImportPage({ wanted }: { wanted: string }) {
  useGithubReturn();
  const github = useGithub();
  const [done, setDone] = useState<ImportResult | null>(null);
  const state = github.status?.state;
  return (
    <div className="page pj">
      <PageHeader title="Import from GitHub" sub="Issues become tickets, with their comments. Nothing changes on GitHub." tools={!done && <Link className="btn btn-s btn-sm" href={wanted ? `/projects/${wanted}` : "/projects"}>Cancel</Link>} />
      {done ? <Imported result={done} onAgain={() => setDone(null)} />
        : github.error ? <Problem title="Could not load your GitHub connection" text="Check your connection and try again." onRetry={github.retry} />
        : !state ? <p className="empty" role="status">Loading…</p>
        : state === "off" ? <Problem title="GitHub is not set up" text="This copy of Fern has no GitHub App, so issues cannot be imported." />
        : (
          <>
            <section className="im-conn">
              <GithubConnection github={github} from="import" />
              {state !== "connected" && <p>Fern asks to read issues and pull requests, and only in the repositories you pick. It cannot change anything there.</p>}
            </section>
            {state === "connected" && <Setup wanted={wanted} onDone={setDone} />}
          </>
        )}
    </div>
  );
}

function Problem({ title, text, onRetry }: { title: string; text: string; onRetry?: () => void }) {
  return (
    <section className="im-done" role="alert">
      <h2>{title}</h2>
      <p>{text}</p>
      {onRetry && <button type="button" className="btn btn-s btn-sm im-retry" onClick={onRetry}>Try again</button>}
    </section>
  );
}

/** Where from and where to, and then which ones. */
function Setup({ wanted, onDone }: { wanted: string; onDone: (result: ImportResult) => void }) {
  const id = useId();
  const userId = authClient.useSession().data?.user.id ?? "";
  const { projects, loading, error: noProjects, retry } = useProjects();
  const repos = useRepos(true);
  const { bring } = useImport();
  const [pickedRepo, setRepo] = useState<string | null>(null);
  const [pickedInto, setInto] = useState<string | null>(null);
  /** The project that had the repository when it was picked. */
  const [linked, setLinked] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ name?: string; key?: string }>({});
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);

  const list = repos.data?.repos ?? [];
  // Held by id once found, because the code can be used again for another project.
  const [startId, setStartId] = useState<string | null>(null);
  const start = projects.find((p) => (startId ? p.id === startId : p.key === wanted));
  if (start && !startId) setStartId(start.id);
  // The project's own repository, until another is picked.
  const repo = pickedRepo ?? list.find((r) => start && r.name.toLowerCase() === repoOf(start.repoUrl))?.name ?? "";
  // A project that is gone has to be picked again. Nothing else, and no new one, takes its place unasked.
  const into = pickedInto ?? (wanted ? start?.id : linked) ?? (wanted ? "" : NEW);
  const project: ProjectView | undefined = projects.find((p) => p.id === into);
  const isNew = into === NEW;
  const name = draft.name ?? repo.split("/")[1]?.replace(/[-_.]+/g, " ").trim().slice(0, TICKET_LIMITS.projectName) ?? "";
  const key = shownKey(name, draft.key);
  const color = PROJECT_COLORS[projects.length % PROJECT_COLORS.length];

  const issues = useIssues(repo);
  // To mark the ones that are there already.
  const there = useQuery({ ...ticketsQuery(userId, project?.key ?? ""), enabled: !!userId && !!project });

  const change = (part: typeof draft) => { setDraft({ ...draft, ...part }); setProblem(""); };
  const save = async (choices: Pick<ImportInput, "issues" | "comments" | "keepPrefix">) => {
    if (!project && !isNew) return setProblem("Pick a project first. The one that was chosen is no longer there.");
    const create: ProjectInput = { key, name, color };
    const taken = projects.find((p) => p.key === key);
    const wrong = project ? null : taken ? `${key} is already used by ${taken.name}.` : firstProblem(create);
    if (wrong) {
      setProblem(wrong);
      document.getElementById(id + (problemField(wrong) === "name" ? "name" : "key"))?.focus();
      return;
    }
    setBusy(true);
    setProblem("");
    const reply = await bring({ ...choices, repo, into: project ? { key: project.key, id: project.id } : { create } });
    setBusy(false);
    if (reply.ok) onDone(reply.result);
    else setProblem(reply.message);
  };

  if (repos.isPending || loading) return <p className="empty" role="status">Loading your repositories…</p>;
  if (noProjects) return <Problem title="Could not load your projects" text="Check your connection and try again." onRetry={retry} />;
  if (repos.isError && !repos.data) return <Problem title="Could not load your repositories" text={repos.error.message} onRetry={() => void repos.refetch()} />;
  if (!list.length) return <Problem title="No repositories to import from" text="Press Choose repositories above, pick the ones Fern may read, then come back here." onRetry={() => void repos.refetch()} />;

  return (
    <>
      <div className="im-from">
        <div className="vault-field">
          <label htmlFor={id + "repo"}>Repository</label>
          <PickList<string>
            id={id + "repo"} className="im-pick" label="Repository" value={repo ? [repo] : []} empty="No repository matches"
            options={list.map((r) => ({ value: r.name, label: r.name, done: r.archived }))}
            trigger={<><span className="pc-cut">{repo || "Pick a repository"}</span><Icon n="chevr" /></>}
            onChange={([next]) => { if (next) { setRepo(next); setLinked(projects.find((p) => repoOf(p.repoUrl) === next.toLowerCase())?.id ?? null); setProblem(""); } }}
          />
        </div>
        <div className="vault-field">
          <label htmlFor={id + "into"}>Project</label>
          <PickList<string>
            id={id + "into"} className="im-pick" label="Project" value={project || isNew ? [into] : []} empty="No project matches"
            options={[{ value: NEW, label: "New project" }, ...projects.map((p) => ({ value: p.id, label: p.name, done: p.parked, mark: <ProjectBadge name={p.name} color={p.color} /> }))]}
            trigger={<><span className="pc-cut">{project ? project.name : isNew ? "New project" : "Pick a project"}</span><Icon n="chevr" /></>}
            onChange={([next]) => { if (next) { setInto(next); setProblem(""); } }}
          />
        </div>
        {isNew && repo && (
          <>
            <div className="vault-field">
              <label htmlFor={id + "name"}>Name</label>
              <input id={id + "name"} className="vault-text" value={name} maxLength={TICKET_LIMITS.projectName} autoComplete="off" onChange={(e) => change({ name: e.target.value })} />
            </div>
            <div className="vault-field im-key">
              <label htmlFor={id + "key"}>Short code</label>
              <input id={id + "key"} className="vault-text mono" value={key} maxLength={5} autoComplete="off" autoCapitalize="characters" spellCheck={false} onChange={(e) => change({ key: shownKey("", e.target.value) })} />
            </div>
          </>
        )}
      </div>
      {problem && <p className="vault-field-err im-err" role="alert">{problem}</p>}

      {!repo ? <p className="bempty">Pick a repository to see its issues.</p>
        : issues.isPending ? <p className="empty" role="status">Loading issues…</p>
        : issues.isError && !issues.data ? <Problem title="Could not load the issues" text={issues.error.message} onRetry={() => void issues.refetch()} />
        : !issues.data.issues.length ? <p className="bempty">This repository has no issues.</p>
        : <IssuePicker key={repo} repo={repo} issues={issues.data.issues} more={issues.data.more} there={project ? there.data ?? [] : []} busy={busy} onImport={(choices) => void save(choices)} />}
    </>
  );
}

/** What was added, and the way back. It stays here when you look at the project and return. */
function Imported({ result, onAgain }: { result: ImportResult; onAgain: () => void }) {
  const { takeBack } = useImport();
  const [undone, setUndone] = useState<{ removed: number; kept: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const { tickets, skipped, shortened, cutComments, droppedLabels, key } = result;
  const undo = async () => {
    setBusy(true);
    setProblem("");
    const reply = await takeBack(result);
    setBusy(false);
    if (reply.ok) setUndone(reply);
    else setProblem(reply.message);
  };
  const notes = undone
    ? [undone.kept > 0 && `${plural(undone.kept, "ticket")} kept, because ${undone.kept === 1 ? "it was" : "they were"} changed or linked since.`]
    : [
      skipped > 0 && `${plural(skipped, "issue")} skipped, already in the project.`,
      shortened > 0 && `${plural(shortened, "title")} shortened to fit.`,
      cutComments > 0 && `${plural(cutComments, "issue")} had more than 500 comments. The rest are only on GitHub.`,
      droppedLabels > 0 && `${plural(droppedLabels, "label")} left out. A ticket has room for ${TICKET_LIMITS.labels}, each up to ${TICKET_LIMITS.label} characters.`,
    ];
  return (
    <section className="im-done" role="status">
      <h2>{undone ? `${plural(undone.removed, "ticket")} removed` : tickets.length ? `${plural(tickets.length, "ticket")} added` : "Nothing new to add"}</h2>
      {notes.map((note) => note && <p key={note}>{note}</p>)}
      {problem && <p className="vault-field-err" role="alert">{problem}</p>}
      <div className="pj-acts">
        <Link className="btn btn-a" href={`/projects/${key}`}>Open project</Link>
        <button type="button" className="btn btn-s" onClick={onAgain}>Import more</button>
        {tickets.length > 0 && !undone && <button type="button" className="btn btn-s" disabled={busy} aria-busy={busy} onClick={() => void undo()}>Undo import</button>}
      </div>
    </section>
  );
}
