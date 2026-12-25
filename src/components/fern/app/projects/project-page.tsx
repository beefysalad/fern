"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { searchTickets } from "@/app/actions/tickets";
import { qk } from "@/components/query-keys";
import { authClient } from "@/lib/auth-client";
import { BLANK_SETUP, filterCount, lanesOf, NO_FILTERS, passes, readSetup, usableFilters, writeSetup, type BoardSetup } from "@/lib/fern/board-view";
import { todayIn } from "@/lib/fern/dates";
import { repoName } from "@/lib/fern/project-view";
import { boardTickets, draftKeyIn, hasUnknown, matchesTicket, visibleTickets, type Found } from "@/lib/fern/ticket-view";
import { refOf, type BulkChange, type TicketInput, type TicketStatus } from "@/lib/fern/tickets";
import { useGithub } from "../../hooks/github";
import { useKept } from "../../hooks/kept";
import { useProjects } from "../../hooks/projects";
import { useTickets } from "../../hooks/tickets";
import { Icon } from "../../icon";
import { useFern } from "../../store";
import { PageHeader } from "../shared";
import { BoardBar, ViewTabs } from "./board-bar";
import { DotsMenu } from "./dots-menu";
import { ExportProject } from "./export-project";
import { QuickView } from "./quick-view";
import { TicketBoard } from "./ticket-board";
import { TicketList } from "./ticket-list";
import { ProjectBadge } from "./ticket-marks";
import type { SaveTitle } from "./title-input";
import { Timeline } from "./timeline";
import "./board.css";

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

/** A letter pressed anywhere on the page, unless it is typed into something or a menu is open. */
function usePageKeys(keys: Record<string, () => void>) {
  const latest = useRef(keys);
  useEffect(() => { latest.current = keys; });
  useEffect(() => {
    const press = (e: KeyboardEvent) => {
      const run = latest.current[e.key.toLowerCase()];
      if (!run || e.defaultPrevented || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if ((e.target as Element | null)?.closest?.("input,textarea,select,[contenteditable=true]")) return;
      // The app's own dialogs stay on the page while they are closed.
      const open = document.querySelectorAll('[data-slot="popover-content"],[data-slot="select-content"],[role="dialog"]');
      if ([...open].some((el) => el.checkVisibility({ visibilityProperty: true }))) return;
      e.preventDefault();
      run();
    };
    document.addEventListener("keydown", press);
    return () => document.removeEventListener("keydown", press);
  }, []);
}

export function ProjectPage({ projectKey }: { projectKey: string }) {
  const router = useRouter();
  const client = useQueryClient();
  const { toast } = useFern();
  const userId = authClient.useSession().data?.user.id ?? "";
  const { projects, loading: projectsLoading } = useProjects();
  const { tickets, loading, error, missing, add, move, patch, changeMany, removeMany, saveShortText } = useTickets(projectKey);
  const project = projects.find((p) => p.key === projectKey);
  const github = useGithub().status?.state ?? "off";
  const draftKey = useDraftKey(userId);
  const projectId = project?.id ?? "";
  const [setup, keep] = useKept<BoardSetup>(
    userId && projectId && `board.${userId}.${projectId}`, BLANK_SETUP,
    () => readSetup(localStorage, userId, projectId), (next) => writeSetup(localStorage, userId, projectId, next),
  );
  const change = (part: Partial<BoardSetup>) => keep({ ...setup, ...part });

  const [search, setSearch] = useState("");
  const [peek, setPeek] = useState<string | null>(null);
  const [composing, setComposing] = useState<{ status: TicketStatus; lane: string } | null>(null);
  const searchBox = useRef<HTMLInputElement>(null);
  const found = useServerSearch(projectKey, search.trim());
  const filters = useMemo(() => usableFilters(setup.filters, tickets), [setup.filters, tickets]);
  const visible = useMemo(() => visibleTickets(tickets, { query: search, found }).filter((t) => passes(t, filters, tickets)), [tickets, search, found, filters]);
  const onBoard = useMemo(() => boardTickets(visible), [visible]);
  const narrowed = filterCount(filters) > 0 || !!search.trim();
  const peeked = tickets.find((t) => t.id === peek);

  // A ticket made elsewhere since the board was read: read the board again, once per reply, so it can be moved.
  const checked = useRef<Found | null>(null);
  useEffect(() => {
    if (!found || checked.current === found) return;
    checked.current = found;
    if (hasUnknown(found, tickets)) void client.refetchQueries({ queryKey: qk.tickets(userId, projectKey), exact: true });
  }, [found, tickets, client, userId, projectKey]);

  const newHref = `/projects/${projectKey}/new`;
  // There is one draft per person, so it is continued in whichever project it was started.
  const draft = projects.find((p) => p.key === draftKey);
  const write = () => router.push(draft ? `/projects/${draft.key}/new` : newHref);

  usePageKeys(missing ? {} : {
    "/": () => searchBox.current?.focus(),
    c: () => {
      // In the first lane that is open, or on a page of its own when there is no column to type in.
      const lane = lanesOf(setup.group, onBoard, tickets, narrowed).find((l) => !setup.shut.includes(`${setup.group}:${l.id}`));
      if (setup.view === "board" && tickets.length && lane) setComposing({ status: "BACKLOG", lane: lane.id });
      else write();
    },
  });

  if (missing) {
    return (
      <div className="page">
        <h1>Project not found</h1>
        <p className="date">There is no project with the code {projectKey}.</p>
        <Link className="btn btn-s btn-sm" href="/projects">Back to Projects</Link>
      </div>
    );
  }

  const addHere = async (input: TicketInput): Promise<string | null> => {
    // The projects could not be read, though the board could.
    if (!project) return "Could not add the ticket. Please try again.";
    const result = await add(project, input);
    if (!result.ok) return result.message;
    const hidden = !passes(result.ticket, filters, tickets) || !matchesTicket(result.ticket, search);
    if (hidden) toast(`${refOf(result.ticket)} added. Your ${search.trim() ? "search" : "filters"} hide it.`);
    return null;
  };
  const closePeek = () => {
    document.querySelector<HTMLElement>(`[data-ticket="${CSS.escape(peek ?? "")}"] a`)?.focus();
    setPeek(null);
  };

  const ready = !loading && !projectsLoading && !error && tickets.length > 0;
  const isBoard = setup.view === "board";
  const today = project?.today ?? todayIn(Intl.DateTimeFormat().resolvedOptions().timeZone);
  const editMany = (changes: BulkChange[], message: string) => void changeMany(projectKey, changes, message);
  const rename: SaveTitle = async (ticket, title, previous) => {
    const saved = await saveShortText(ticket, "title", title, previous).catch(() => null);
    if (saved?.ok) return { ok: true };
    const latest = saved && "latest" in saved ? saved.latest?.text : undefined;
    toast(latest === undefined ? "Could not save the title. Please try again." : `${refOf(ticket)} was renamed somewhere else to “${latest}”. Press Enter in its title to use yours, or Esc to keep that one.`);
    return { ok: false, latest };
  };
  return (
    <div className={"page pj-page" + (ready && setup.view !== "list" ? " fit" : "")}>
      <PageHeader
        title={<>{project && <ProjectBadge name={project.name} color={project.color} />}{project?.name ?? projectKey}</>}
        sub={
          <span className="pj-sub-line">
            <span className="mono">{projectKey}</span>
            {project && <span>{project.open} open</span>}
            {project?.repoUrl && <a className="pj-repo" href={project.repoUrl} target="_blank" rel="noopener noreferrer">{repoName(project.repoUrl)}</a>}
            {project?.description && <span className="pj-about" title={project.description}>{project.description}</span>}
          </span>
        }
        tools={
          <DotsMenu label="Project actions">
            <Link href={`/projects/${projectKey}/edit`}><Icon n="pen" />Edit project</Link>
            {github !== "off" && <Link href={`/projects/import?project=${projectKey}`}><Icon n="inbox" />Import from GitHub</Link>}
            {project && <ExportProject project={project} />}
          </DotsMenu>
        }
        action={{ label: draft ? "Continue draft" : "New ticket", onClick: write }}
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
          <ViewTabs view={setup.view} onView={(view) => change({ view })} />
          <BoardBar
            setup={{ ...setup, filters }} tickets={tickets} search={search} searchBox={searchBox} onSearch={setSearch} onChange={change}
            onClear={narrowed ? () => { change({ filters: NO_FILTERS }); setSearch(""); } : null}
          />
          {isBoard ? (
            <div className="pj-work">
              <div className="pj-board">
                <TicketBoard
                  tickets={onBoard} all={tickets} group={setup.group} hidden={setup.hidden} shut={setup.shut} narrowed={narrowed}
                  today={today}
                  peek={peeked?.id ?? null} composing={composing} onCompose={setComposing}
                  onPeek={(t) => (t ? setPeek(t.id) : closePeek())} onShut={(shut) => change({ shut })}
                  onMove={move} onPatch={(t, fields) => void patch(t, fields)} onAdd={addHere}
                />
              </div>
              {peeked && <QuickView key={peeked.id} card={peeked} tickets={tickets} projects={projects} onClose={closePeek} />}
            </div>
          ) : setup.view === "timeline" ? (
            <Timeline tickets={visible} all={tickets} shut={setup.shut} narrowed={narrowed} today={today} onShut={(shut) => change({ shut })} onEdit={editMany} />
          ) : (
            <TicketList tickets={visible} all={tickets} setup={setup} narrowed={narrowed} today={today} onChange={change} onEdit={editMany} onDelete={removeMany} onTitle={rename} />
          )}
        </>
      )}
    </div>
  );
}
