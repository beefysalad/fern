"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { searchTickets } from "@/app/actions/tickets";
import { qk } from "@/components/query-keys";
import { authClient } from "@/lib/auth-client";
import { boardTickets, draftKeyIn, hasUnknown, quickAdd, visibleTickets, type Found, type Move } from "@/lib/fern/ticket-view";
import { TICKET_LIMITS, WORK_TYPES, type TicketCard, type TicketType } from "@/lib/fern/tickets";
import { Icon } from "../../icon";
import { useProjects } from "../../hooks/projects";
import { useTickets } from "../../hooks/tickets";
import { PageHeader } from "../shared";
import { TicketBoard } from "./ticket-board";
import { TicketList } from "./ticket-list";
import "./board.css";

type View = "board" | "list";
const VIEW_KEY = "fern.tickets.view";
const viewListeners = new Set<() => void>();
// Kept here too, for a browser that refuses storage.
let chosen: View | null = null;

function subscribeView(change: () => void) {
  viewListeners.add(change);
  return () => { viewListeners.delete(change); };
}

function readView(): View {
  if (chosen) return chosen;
  try { return localStorage.getItem(VIEW_KEY) === "list" ? "list" : "board"; } catch { return "board"; }
}

function chooseView(view: View) {
  chosen = view;
  try { localStorage.setItem(VIEW_KEY, view); } catch { /* It still holds until the tab closes. */ }
  viewListeners.forEach((change) => change());
}

const noSubscribe = () => () => {};

/** The project of the new ticket being written in this browser, or "". Read after mount, as the server has no storage. */
function useDraftKey(userId: string): string {
  return useSyncExternalStore(noSubscribe, () => {
    try { return userId ? draftKeyIn(localStorage, userId) : ""; } catch { return ""; }
  }, () => "");
}

/** The server's search, which also reads descriptions, from two characters on. */
function useServerSearch(key: string, query: string): Found | null {
  const [found, setFound] = useState<Found | null>(null);
  useEffect(() => {
    if (query.length < 2) return;
    let stale = false;
    const timer = setTimeout(() => {
      // A search that fails leaves the matches found here.
      searchTickets(query.slice(0, 200), key).then((reply) => {
        if (!stale && reply.ok) setFound({ query, tickets: reply.tickets });
      }, () => {});
    }, 250);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [key, query]);
  return query.length < 2 ? null : found;
}

const FILTERS: { value: TicketType | null; label: string }[] = [{ value: null, label: "All" }, ...WORK_TYPES.map((t) => ({ value: t.value, label: t.label + "s" }))];

export function ProjectPage({ projectKey }: { projectKey: string }) {
  const router = useRouter();
  const client = useQueryClient();
  const userId = authClient.useSession().data?.user.id ?? "";
  const { projects, loading: projectsLoading } = useProjects();
  const { tickets, loading, error, missing, add, move } = useTickets(projectKey);
  const project = projects.find((p) => p.key === projectKey);
  const draftKey = useDraftKey(userId);
  const view = useSyncExternalStore(subscribeView, readView, () => "board" as View);

  const [type, setType] = useState<TicketType | null>(null);
  const [search, setSearch] = useState("");
  const found = useServerSearch(projectKey, search.trim());
  const visible = useMemo(() => visibleTickets(tickets, { type, query: search, found }), [tickets, type, search, found]);
  const onBoard = useMemo(() => boardTickets(visible), [visible]);
  const hintId = useId();

  // A ticket made elsewhere since the board was read: read the board again, once per reply, so it can be moved.
  const checked = useRef<Found | null>(null);
  useEffect(() => {
    if (!found || checked.current === found) return;
    checked.current = found;
    if (hasUnknown(found, tickets)) void client.refetchQueries({ queryKey: qk.tickets(userId, projectKey), exact: true });
  }, [found, tickets, client, userId, projectKey]);

  const [line, setLine] = useState("");
  const [adding, setAdding] = useState(false);
  const [problem, setProblem] = useState("");
  const [added, setAdded] = useState("");
  const parsed = quickAdd(line);

  if (missing) {
    return (
      <div className="page">
        <h1>Project not found</h1>
        <p className="date">There is no project with the code {projectKey}.</p>
        <Link className="btn btn-s btn-sm" href="/projects">Back to Projects</Link>
      </div>
    );
  }

  const newHref = `/projects/${projectKey}/new`;
  // There is one draft per person, so it is continued in whichever project it was started.
  const draft = projects.find((p) => p.key === draftKey);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!parsed || adding) return;
    // The projects could not be read, though the board could.
    if (!project) return setProblem("Could not add the ticket. Please try again.");
    const sent = line;
    setAdding(true);
    setProblem("");
    setAdded("");
    const result = await add(project, { ...parsed, status: "BACKLOG" });
    setAdding(false);
    if (!result.ok) return setProblem(result.message);
    // Only what was sent is cleared, and the filters that could hide the new ticket with it.
    setLine((now) => (now === sent ? "" : now));
    setType(null);
    setSearch("");
    setAdded(`${projectKey}-${result.ticket.number} added to Backlog`);
  };

  const onMove = (ticket: TicketCard, to: Move) => move(ticket, to);

  const doing = boardTickets(tickets).filter((t) => t.status === "DOING").length;
  const hint = problem || (parsed ? `${WORK_TYPES.find((t) => t.value === parsed.type)!.label}, goes to Backlog` : added || "Quick add takes one line. Use New ticket for a description and more fields.");

  return (
    <div className="page pj-page">
      <PageHeader
        title={<>{project && <span className="pj-dot" style={{ background: project.color }} aria-hidden="true" />}{project?.name ?? projectKey}</>}
        sub={
          <>
            {project?.description}
            {project?.description && project.repoUrl && " "}
            {project?.repoUrl && <a className="pj-repo" href={project.repoUrl} target="_blank" rel="noopener noreferrer">GitHub repo</a>}
          </>
        }
        tools={<Link className="btn btn-s btn-sm" href={`/projects/${projectKey}/edit`}>Edit project</Link>}
        action={{ label: draft ? "Continue draft" : "New ticket", onClick: () => router.push(draft ? `/projects/${draft.key}/new` : newHref) }}
      />

      {loading || projectsLoading ? (
        <p className="empty" role="status">Loading tickets…</p>
      ) : error ? (
        <section className="pj-first" role="alert">
          <h2>Could not load the tickets</h2>
          <p>Check your connection and try again.</p>
          <button type="button" className="btn btn-s btn-sm" onClick={() => void client.refetchQueries({ queryKey: qk.tickets(userId, projectKey) })}>Try again</button>
        </section>
      ) : !tickets.length ? (
        <section className="pj-first">
          <h2>{project?.name ?? projectKey} is ready</h2>
          <p>Tickets are numbered {projectKey}-1, {projectKey}-2 and so on. Start with the next small thing you want done.</p>
          <Link className="btn btn-a" href={newHref}>Write the first ticket</Link>
        </section>
      ) : (
        <>
          <form className="pj-add" onSubmit={(e) => void submit(e)}>
            <input value={line} onChange={(e) => { setLine(e.target.value); setProblem(""); }} aria-label="Quick ticket" aria-describedby={hintId} placeholder="Quick one? bug: undo gets stuck" autoComplete="off" />
            <button type="submit" className="btn btn-s btn-sm" aria-disabled={!parsed || adding || undefined}>{adding ? "Adding…" : "Add"}</button>
          </form>
          <p id={hintId} className={"pj-hint" + (problem ? " bad" : "")} aria-live="polite">{hint}</p>

          <div className="pj-bar">
            <div className="seg" role="group" aria-label="View">
              {(["board", "list"] as const).map((v) => (
                <button key={v} type="button" className={view === v ? "on" : ""} aria-pressed={view === v} onClick={() => chooseView(v)}>{v === "board" ? "Board" : "List"}</button>
              ))}
            </div>
            <div className="seg" role="group" aria-label="Type">
              {FILTERS.map((f) => (
                <button key={f.label} type="button" className={type === f.value ? "on" : ""} aria-pressed={type === f.value} onClick={() => setType(f.value)}>{f.label}</button>
              ))}
            </div>
            <label className="pj-search">
              <Icon n="search" />
              <input type="search" value={search} maxLength={TICKET_LIMITS.title} onChange={(e) => setSearch(e.target.value)} aria-label="Search tickets" placeholder="Search tickets" autoComplete="off" spellCheck={false} />
            </label>
          </div>

          {doing > TICKET_LIMITS.doingNudge && <p className="pj-nudge">{doing} tickets in Doing. Finish or move one back before starting more.</p>}

          {view === "board" ? <TicketBoard tickets={onBoard} onMove={onMove} /> : <TicketList tickets={visible} />}
        </>
      )}
    </div>
  );
}
