"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { dayName, dueAcross, findProjects, PROJECT_SORTS, repoName, sortProjects, timeAgo, type ProjectSort } from "@/lib/fern/project-view";
import { refOf, type ProjectPatch, type ProjectView } from "@/lib/fern/tickets";
import { Choice } from "../../fields";
import { useGithub } from "../../hooks/github";
import { useKept } from "../../hooks/kept";
import { useProjects } from "../../hooks/projects";
import { Icon } from "../../icon";
import { PageIntro } from "../../intro/page-intro";
import { useFern } from "../../store";
import { PageHeader } from "../shared";
import { DotsMenu } from "./dots-menu";
import { ExportProject } from "./export-project";
import { TicketId } from "./ticket-bits";
import { ticketHref } from "./ticket-card";
import { DueMark, PriorityIcon, ProjectBadge, TypeIcon } from "./ticket-marks";
import "./projects.css";

const SORT_KEY = "fern.projects.sort";
const DUE_SHOWN = 8;
const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

function readSort(): ProjectSort {
  try { return PROJECT_SORTS.find((s) => s.value === localStorage.getItem(SORT_KEY))?.value ?? "recent"; } catch { return "recent"; }
}
function writeSort(sort: ProjectSort) {
  try { localStorage.setItem(SORT_KEY, sort); } catch { /* It still holds until the tab closes. */ }
}

function ProjectCard({ p, onPark, onPin }: { p: ProjectView; onPark: () => void; onPin: () => void }) {
  const counts = [["doing", p.doing], ["next", p.next], ["backlog", p.backlog], ["done", p.done]] as const;
  const working = p.doing > 0;
  return (
    <li className="pc">
      <div className="pc-h">
        <ProjectBadge name={p.name} color={p.color} />
        <div className="pc-name">
          <h2><Link className="pc-link" href={"/projects/" + p.key}>{p.name}</Link></h2>
          <p><span className="mono">{p.key}</span>{p.repoUrl && <span className="pc-cut">{repoName(p.repoUrl)}</span>}</p>
        </div>
        {p.pinnedAt && <span className="pc-pin" role="img" aria-label="Pinned to the sidebar" title="Pinned to the sidebar"><Icon n="pin" /></span>}
        <DotsMenu label={`Actions for ${p.name}`}>
          <Link href={`/projects/${p.key}/new`}><Icon n="plus" />New ticket</Link>
          <Link href={`/projects/${p.key}/edit`}><Icon n="pen" />Edit project</Link>
          <button type="button" onClick={onPin}><Icon n="pin" />{p.pinnedAt ? "Unpin from sidebar" : "Pin to sidebar"}</button>
          <ExportProject project={p} />
          <button type="button" onClick={onPark}><Icon n="archive" />Park project</button>
        </DotsMenu>
      </div>
      <div className="pc-n">
        <div className="pc-bar" role="img" aria-label={`${p.done} of ${p.total} done`}>
          {[counts[3], counts[0], counts[1], counts[2]].map(([name, count]) => count > 0 && <i key={name} className={name} style={{ flex: count }} />)}
        </div>
        <div className="pc-leg">{counts.map(([name, count]) => <span key={name}><i className={name} /><b>{count}</b>{name}</span>)}</div>
      </div>
      <div className="pc-now">
        <p className="pc-lab">{working ? "In progress" + (p.doing > 2 ? `, ${p.doing} tickets` : "") : p.focus.length ? "Up next" : p.total ? "Nothing in progress" : "No tickets yet"}</p>
        {p.focus.map((t, i) => (
          <div key={t.number}>
            <Link className="pc-row" href={ticketHref({ key: p.key, number: t.number })}><TypeIcon type={t.type} /><span className="pc-cut">{t.title}</span><TicketId ticket={{ key: p.key, number: t.number }} /></Link>
            {i === 0 && t.leftOff && <p className="pc-left">{t.leftOff}</p>}
          </div>
        ))}
      </div>
      <div className="pc-f">
        {p.overdue > 0 && <span className="tg bad">{p.overdue} overdue</span>}
        {p.blocked > 0 && <span className="tg">{p.blocked} blocked</span>}
        {p.nextDue ? <span className="pc-cut" title={p.nextDue.title}>{refOf({ key: p.key, number: p.nextDue.number })} due {dayName(p.nextDue.dueDate, p.today).replace(/^T/, "t")}</span>
          : !p.overdue && <span className="pc-cut">No due dates</span>}
        <time dateTime={p.lastActivity} title="Last activity">{timeAgo(p.lastActivity)}</time>
      </div>
    </li>
  );
}

function DueSoon({ projects }: { projects: ProjectView[] }) {
  const [more, setMore] = useState(false);
  const due = dueAcross(projects);
  if (!due.length) return null;
  return (
    <section>
      <h2 className="pj-h2">Due in the next two weeks<span>{due.length}</span></h2>
      <ul className="pj-rows">
        {(more ? due : due.slice(0, DUE_SHOWN)).map((t) => (
          <li key={refOf(t)}>
            <Link className="pj-due" href={ticketHref(t)}>
              <PriorityIcon priority={t.priority} /><TypeIcon type={t.type} /><TicketId ticket={t} />
              <span className="pc-cut">{t.title}</span>
              {t.blocked && <span className="tg">Blocked</span>}
              <DueMark day={t.dueDate} today={projects[0].today} />
            </Link>
          </li>
        ))}
      </ul>
      {due.length > DUE_SHOWN && <button type="button" className="badd" aria-expanded={more} onClick={() => setMore(!more)}>{more ? "Show fewer" : `Show all ${due.length}`}</button>}
    </section>
  );
}

export function ProjectsOverview() {
  const router = useRouter();
  const { toast } = useFern();
  const { projects, loading, error, edit } = useProjects();
  const [sort, setSort] = useKept<ProjectSort>("projects.sort", "recent", readSort, writeSort);
  const github = useGithub().status?.state ?? "off";
  const [query, setQuery] = useState("");
  const found = sortProjects(findProjects(projects, query), sort);
  const active = found.filter((p) => !p.parked);
  const parked = found.filter((p) => p.parked);
  const live = projects.filter((p) => !p.parked);

  const change = async (p: ProjectView, patch: ProjectPatch, undo: ProjectPatch, done: string) => {
    const result = await edit(p, patch);
    if (!result.ok) return toast(result.message);
    toast(done, () => {
      void edit(p, undo).then((undone) => { if (!undone.ok) toast(undone.message); });
    });
  };
  const park = (p: ProjectView, on: boolean) => change(p, { parked: on }, { parked: !on }, on ? `${p.name} parked` : `${p.name} is back`);
  const pin = (p: ProjectView, on: boolean) => change(p, { pinned: on }, { pinned: !on }, on ? `${p.name} pinned to the sidebar` : `${p.name} unpinned`);

  return (
    <div className="page pj">
      <PageIntro page="projects" />
      <PageHeader
        title="Projects"
        sub={live.length ? `${plural(live.length, "active project")}, ${plural(live.reduce((sum, p) => sum + p.doing, 0), "ticket")} in progress` : "Things you are building, and where you left each one."}
        tools={github !== "off" && <Link className="btn btn-s btn-sm" href="/projects/import">Import from GitHub</Link>}
        action={{ label: "New project", onClick: () => router.push("/projects/new"), tour: "projects-new" }}
      />
      {loading ? (
        <div className="pj-grid" aria-busy="true" aria-label="Loading your projects">
          <div className="vault-skel-bar pj-skel" /><div className="vault-skel-bar pj-skel" /><div className="vault-skel-bar pj-skel" />
        </div>
      ) : error ? (
        <section className="vault-empty" role="alert">
          <p className="vault-empty-t">Could not load your projects</p>
          <p className="vault-empty-s">Check your connection and reload the page.</p>
        </section>
      ) : !projects.length ? (
        <section className="vault-empty">
          <p className="vault-empty-t">No projects yet</p>
          <p className="vault-empty-s">Create a project, then add tickets to it.</p>
        </section>
      ) : (
        <>
          <div className="pj-tools">
            <label className="pj-search">
              <Icon n="search" />
              <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Find a project" placeholder="Find a project" autoComplete="off" spellCheck={false} />
            </label>
            <Choice<ProjectSort> className="pj-fbtn" ariaLabel="Sort projects" size="sm" value={sort} options={PROJECT_SORTS} onChange={setSort} />
          </div>
          {active.length > 0 ? <ul className="pj-grid">{active.map((p) => <ProjectCard key={p.id} p={p} onPark={() => void park(p, true)} onPin={() => void pin(p, !p.pinnedAt)} />)}</ul>
            : (!query.trim() || !parked.length) && (
              <section className="vault-empty">
                <p className="vault-empty-t">{query.trim() ? "No project matches" : "No active projects"}</p>
                <p className="vault-empty-s">{query.trim() ? "Try another name or code." : "Bring one back, or create a new one."}</p>
              </section>
            )}
          {!query.trim() && <DueSoon projects={projects} />}
          {parked.length > 0 && (
            <section>
              <h2 className="pj-h2">Parked<span>{parked.length}</span></h2>
              <ul className="pj-rows">
                {parked.map((p) => (
                  <li key={p.id} className="pj-parked">
                    <ProjectBadge name={p.name} color={p.color} />
                    <Link className="pc-cut" href={"/projects/" + p.key}><b>{p.name}</b> <span className="pj-id">{p.key}</span></Link>
                    <span>{p.open} open</span>
                    <time dateTime={p.lastActivity}>{timeAgo(p.lastActivity)}</time>
                    <button type="button" className="btn btn-s btn-sm" aria-label={`Bring back ${p.name}`} onClick={() => void park(p, false)}>Bring back</button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </div>
  );
}
