"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { authClient } from "@/lib/auth-client";
import { openNewTicket } from "@/lib/fern/new-ticket";
import { isSaveShortcut } from "@/lib/fern/save-shortcut";
import { dropNoteDrafts } from "@/lib/fern/note-drafts";
import { settingsTabHref } from "@/lib/fern/settings-tabs";
import type { TextStatus } from "@/lib/fern/text-saver";
import { hasSignedOut } from "@/lib/fern/ticket-drafts";
import { isSet, type FieldKey } from "@/lib/fern/ticket-fields";
import { openTicketEditor, type Offer, type TextView } from "@/lib/fern/ticket-editor";
import { refsFor } from "@/lib/fern/ticket-refs";
import { refOf, type ExactTicket, type ProjectView, type TicketDetail, type TicketFields as Fields, type TicketRef, type TicketType } from "@/lib/fern/tickets";
import { Choice } from "../../fields";
import { usePageTree } from "../../hooks/pages";
import { useProjects } from "../../hooks/projects";
import { useTicket, useTickets } from "../../hooks/tickets";
import { Icon } from "../../icon";
import { useFern } from "../../store";
import { MarkdownField } from "./markdown-field";
import { StatusPill, type StatusTo } from "./status-choice";
import { TicketActivity } from "./ticket-activity";
import { PriorityMark, TicketId, TypeMark } from "./ticket-bits";
import { TicketFields } from "./ticket-fields";
import { LinkedTickets, SubTickets } from "./ticket-relations";
import "./ticket.css";

const STATUS: Record<TextStatus, string> = {
  saved: "Saved", saving: "Saving…", retrying: "Not saved, retrying", conflict: "Not saved", invalid: "Not saved", missing: "Not saved",
};
const NAMES: Record<Offer["copy"]["field"], string> = { title: "title", description: "description", leftOff: "“Where I left off” note" };

function Note({ title, text, retry }: { title: string; text: string; retry?: boolean }) {
  return (
    <div className="page">
      <section className="vault-empty" role="alert">
        <p className="vault-empty-t">{title}</p>
        <p className="vault-empty-s">{text}</p>
        {retry
          ? <button type="button" className="btn btn-s btn-sm vault-retry" onClick={() => location.reload()}>Try again</button>
          : <Link href="/projects" className="btn btn-s btn-sm vault-retry">Back to Projects</Link>}
      </section>
    </div>
  );
}
const NotFound = () => <Note title="Ticket not found" text="It may have been deleted, or the address is not right." />;
const Failed = ({ what }: { what: string }) => <Note title={`Could not load ${what}`} text="Check your connection and try again." retry />;
const Loading = () => <div className="page"><div className="pg-skel" aria-busy="true" role="status" aria-label="Loading ticket" /></div>;

function Crumbs({ projectKey, project, last }: { projectKey: string; project?: ProjectView; last: string }) {
  return (
    <nav className="pg-crumbs" aria-label="Breadcrumb">
      <Link href="/projects">Projects</Link>
      <span><Icon n="chevr" /><Link href={`/projects/${projectKey}`}><span className="pg-t">{project?.name ?? projectKey}</span></Link></span>
      <span aria-current="page"><Icon n="chevr" />{last}</span>
    </nav>
  );
}

/** One line while typing, as many as it needs to be read. */
function TitleBox({ value, onChange, describedBy, invalid, disabled, focusRef }: {
  value: string; onChange: (text: string) => void; describedBy?: string; invalid: boolean; disabled?: boolean; focusRef?: React.Ref<HTMLTextAreaElement>;
}) {
  return (
    <textarea
      ref={focusRef}
      className="pg-title tk-title"
      rows={1}
      value={value}
      readOnly={disabled}
      placeholder="What needs doing?"
      aria-label="Title"
      aria-invalid={invalid || undefined}
      aria-describedby={describedBy}
      onChange={(e) => onChange(e.target.value.replace(/\s*\n\s*/g, " "))}
      onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }}
    />
  );
}

/** An existing ticket. */
export function TicketPage({ projectKey, number }: { projectKey: string; number: number | null }) {
  return number === null ? <NotFound /> : <LoadTicket key={`${projectKey}-${number}`} projectKey={projectKey} number={number} />;
}

type Actions = ReturnType<typeof useTicket>;

function LoadTicket({ projectKey, number }: { projectKey: string; number: number }) {
  const userId = authClient.useSession().data?.user.id ?? "";
  const actions = useTicket({ key: projectKey, number });
  // The last ticket read stays while it is read again, and when it turns out to be gone: text may still be unsaved in it.
  const [last, setLast] = useState<TicketDetail | null>(null);
  // A new ticket can have the code of a deleted one. It waits until nothing is unsaved in the page of the old one.
  const now = actions.ticket;
  if (now && now !== last && (!last || now.id === last.id)) setLast(now);
  const ticket = last ?? now;
  if (ticket && userId) {
    return <OpenTicket key={ticket.id} ticket={ticket} userId={userId} actions={actions} gone={actions.missing || (!!now && now.id !== ticket.id)} onLeft={() => { if (now) setLast(now); }} />;
  }
  if (actions.missing) return <NotFound />;
  return actions.error ? <Failed what="the ticket" /> : <Loading />;
}

/** `gone` is a ticket that was deleted, and `onLeft` is called once nothing in it is unsaved any more. */
function OpenTicket({ ticket, userId, actions, gone, onLeft }: { ticket: TicketDetail; userId: string; actions: Actions; gone: boolean; onLeft: () => void }) {
  const router = useRouter();
  const { toast } = useFern();
  const name = refOf(ticket);
  const { projects } = useProjects();
  const project = projects.find((p) => p.key === ticket.key);
  // Also lets Undo put a moved or deleted ticket back in its old place.
  const { tickets, add } = useTickets(ticket.key);
  const refs = useMemo(() => refsFor(projects, project?.repoUrl ?? null, tickets), [projects, project, tickets]);
  const pages = usePageTree().rows;
  const id = useId();
  const [writing, setWriting] = useState(false);
  const [choosing, setChoosing] = useState(0);
  const deleting = useRef(false);
  /** Deleted from here, until the page is shown again: nothing may take the place of the Undo. */
  const deleted = useRef(false);

  const [editor] = useState(() => {
    const { editText } = actions;
    return openTicketEditor({
      store: localStorage, userId, ticketId: ticket.id, projectKey: ticket.key, name, ticket,
      startDescription: ({ text, base }, on) => editText({ ...ticket, description: text, revision: base }, "description", on),
      startShortText: (field, { text }, on) => editText({ ...ticket, [field]: text }, field, on),
    });
  });
  const view = useSyncExternalStore(editor.subscribe, editor.getView, editor.getView);
  const toastRef = useRef(toast);
  useEffect(() => { toastRef.current = toast; });

  // Next keeps a page you left mounted but hidden: its effects stop, and run again when it is shown.
  const shown = useRef(false);
  useEffect(() => {
    shown.current = true;
    if (!deleting.current) deleted.current = false;
    editor.show();
    const flush = () => void editor.flush();
    const hide = () => { if (document.visibilityState === "hidden") flush(); };
    const warn = (e: BeforeUnloadEvent) => { if (!hasSignedOut() && editor.getView().unsaved) e.preventDefault(); };
    const save = (e: KeyboardEvent) => {
      if (!isSaveShortcut(e)) return;
      e.preventDefault();
      void editor.flush().then(() => {
        const { title, unsaved } = editor.getView();
        if (title.blank) toastRef.current("A title is needed. The old one is kept.");
        else if (!unsaved) toastRef.current("Saved");
      });
    };
    document.addEventListener("keydown", save);
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", flush);
    window.addEventListener("beforeunload", warn);
    return () => {
      document.removeEventListener("keydown", save);
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("pagehide", flush);
      window.removeEventListener("beforeunload", warn);
      shown.current = false;
      editor.leave();
    };
  }, [editor]);

  useEffect(() => { editor.sync(ticket); }, [editor, ticket]);
  // Brought back, here with Undo or somewhere else.
  const wasGone = useRef(false);
  useEffect(() => {
    if (wasGone.current && !gone) editor.resend();
    wasGone.current = gone;
  }, [editor, gone]);

  const left = gone && !view.unsaved;
  const leftRef = useRef(onLeft);
  useEffect(() => { leftRef.current = onLeft; });
  useEffect(() => { if (left) leftRef.current(); }, [left, actions.ticket]);

  if (left) return actions.missing ? <NotFound /> : <Loading />;

  /** Choices save at once; the status counts them in. */
  const saving = async (work: Promise<boolean>) => {
    setChoosing((n) => n + 1);
    try { return await work; } finally { setChoosing((n) => n - 1); }
  };
  const status: TextStatus = choosing && view.status === "saved" ? "saving" : view.status;
  const bringBack = async (offer: Offer) => {
    if (await editor.bringBack(offer)) return;
    toast("What is on screen is not saved yet. Save that first, then bring this back.");
  };
  const move = (moved: ExactTicket, to: StatusTo) => void saving(actions.move(moved, to));
  const showOnToday = (on: boolean) => void saving(actions.patch(ticket, { showOnToday: on }));
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast(`Copied “${text}”`);
    } catch { toast(`Could not copy. Type: ${text}`); }
  };
  const remove = async () => {
    // A second press would find the ticket gone, and its message would take the place of Undo.
    if (deleting.current) return;
    deleting.current = true;
    deleted.current = true;
    await editor.flush();
    const removed = actions.remove(ticket); // offers Undo, and says so when it failed
    if (shown.current) router.push(`/projects/${ticket.key}`);
    if (await removed) dropNoteDrafts(ticket.id);
    else deleted.current = false;
    deleting.current = false;
  };
  const problem = (text: TextView, part: string) =>
    text.message ? <p className="tk-err" id={`${id}-${part}`} role="alert">{text.message}. {text.unsaved && "It is not saved yet."}</p> : null;

  return (
    <div className="page tk">
      <div className="pg-bar">
        <Crumbs projectKey={ticket.key} project={project} last={name} />
        <span className={"pg-status " + status} role="status">{STATUS[status]}</span>
        {status === "retrying" && <button type="button" className="btn btn-s btn-sm" onClick={() => void editor.flush()}>Try now</button>}
      </div>

      {(gone || view.status === "missing") && (
        <div className="pg-banner warn" role="alert">
          <div><b>This ticket is no longer here.</b> It was deleted, so what you typed cannot be saved. Your text is kept in this browser. Copy it if you need it.</div>
          <div className="pg-banner-act"><Link className="btn btn-s btn-sm" href="/projects">Back to Projects</Link></div>
        </div>
      )}
      {view.status === "invalid" && ![view.title, view.description, view.leftOff].some((text) => text.message) && (
        <div className="pg-banner warn" role="alert"><div><b>Your text cannot be saved as it is.</b> Remove the last thing you added. It is kept in this browser meanwhile.</div></div>
      )}
      {(["title", "description", "leftOff"] as const).map((field) => view[field].latest !== null && (
        <Conflict key={field} name={NAMES[field]} latest={view[field].latest} onChoose={(choice) => editor[field].resolve(choice)} />
      ))}
      {view.offers.filter((offer, i, all) => all.findIndex((o) => o.copy.field === offer.copy.field) === i && view[offer.copy.field].latest === null).map((offer) => (
        <div className="pg-banner" role="status" key={offer.tabId + offer.copy.field}>
          <div>
            <b>Unsaved text found for the {NAMES[offer.copy.field]}.</b> It was not saved last time.
            <details className="tk-see"><summary>See it</summary><pre>{offer.copy.text}</pre></details>
          </div>
          <div className="pg-banner-act">
            <button type="button" className="btn btn-s btn-sm" onClick={() => editor.discard(offer)}>Discard</button>
            <button type="button" className="btn btn-a btn-sm" onClick={() => void bringBack(offer)}>Bring it back</button>
          </div>
        </div>
      ))}

      <div className="tk-cols">
        <section className="tk-main" aria-label="Ticket" onBlur={() => editor.blur()}>
          <div className="tk-marks">
            <TicketId ticket={ticket} /><TypeMark type={ticket.type} /><PriorityMark priority={ticket.priority} />
            <StatusPill ariaLabel="Status" status={ticket.status} wontDo={ticket.wontDo} onChange={(to) => move(ticket, to)} />
            {ticket.status !== "DONE" && ticket.waitsOn.length > 0 && <span className="tg bad">Blocked by {ticket.waitsOn.map((waits) => refOf({ key: ticket.key, number: waits })).join(", ")}</span>}
            <div className="tk-top">
              <button type="button" className="btn btn-s btn-sm" onClick={() => void copy(`Work on ${name}`)}><Icon n="copy" />Copy “Work on {name}”</button>
              <More>
                {ticket.status !== "DONE" && ticket.type !== "EPIC" && <button type="button" onClick={() => showOnToday(!ticket.showOnToday)}><Icon n="sun" />{ticket.showOnToday ? "Take off Today" : "Show on Today"}</button>}
                <button type="button" onClick={() => void copy(name)}><Icon n="copy" />Copy {name}</button>
                {!ticket.wontDo && <button type="button" onClick={() => move(ticket, { status: "DONE", wontDo: true })}><Icon n="x" />Close as Won&apos;t do</button>}
                <button type="button" className="tk-del" onClick={() => void remove()}><Icon n="trash" />Delete ticket</button>
              </More>
            </div>
          </div>
          <TitleBox value={view.title.text} onChange={(text) => editor.title.edit(text)} invalid={view.title.blank || !!view.title.message} describedBy={`${id}-title`} />
          {view.title.blank ? <p className="tk-err" id={`${id}-title`} role="alert">A title is needed, so an empty one is not saved. The old one is kept.</p> : problem(view.title, "title")}

          {ticket.type !== "EPIC" && (
            <div className="tk-left">
              <label htmlFor={`${id}-left`}><Icon n="bookmark" />Where I left off</label>
              <textarea id={`${id}-left`} rows={1} value={view.leftOff.text} placeholder="A line for next time" aria-invalid={!!view.leftOff.message || undefined} aria-describedby={`${id}-leftOff`} onChange={(e) => editor.leftOff.edit(e.target.value)} />
              {problem(view.leftOff, "leftOff")}
            </div>
          )}

          <MarkdownField
            refs={refs}
            value={view.description.text}
            type={ticket.type}
            writing={writing}
            onWriting={setWriting}
            describedBy={`${id}-description`}
            onChange={(text, how) => {
              editor.description.edit(text);
              if (how === "ticked") void editor.description.flush();
            }}
          />
          {problem(view.description, "description")}

          <SubTickets ticket={ticket} tickets={tickets} project={project} onMove={move} onAdd={(to, input) => add(to, input)} />
          <LinkedTickets ticket={ticket} tickets={tickets} onMove={move} onPatch={(other, patch) => void saving(actions.patch(other, patch))} />
          <TicketActivity ticket={ticket} refs={refs} actions={actions} />
        </section>

        <aside className="tk-side" aria-label="Ticket details">
          <TicketFields
            self={ticket}
            status={ticket.status}
            type={ticket.type}
            values={ticket}
            page={ticket.page}
            tickets={tickets}
            pages={pages}
            wontDo={ticket.wontDo}
            color={ticket.color}
            showOnToday={ticket.showOnToday}
            onStatus={(to) => move(ticket, to)}
            onToday={showOnToday}
            onPatch={(patch) => saving(actions.patch(ticket, patch))}
            deleted={deleted}
          />
          <p className="tk-note">Created <time dateTime={ticket.createdAt}>{new Date(ticket.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}</time></p>
          <p className="tk-note">Claude or Codex can work on this ticket <Link href={settingsTabHref("connections")}>once it can reach Projects</Link>.</p>
        </aside>
      </div>
    </div>
  );
}

/** Nothing is overwritten until the person has chosen. */
function Conflict({ name, latest, onChoose }: { name: string; latest: string | null; onChoose: (choice: "mine" | "latest") => void }) {
  return (
    <div className="pg-banner warn" role="alert">
      <div>
        <b>The {name} changed somewhere else.</b> Yours is still on screen and nothing was overwritten.
        <details className="tk-see"><summary>See the newer one</summary><pre>{latest || "It is empty now."}</pre></details>
      </div>
      <div className="pg-banner-act">
        <button type="button" className="btn btn-s btn-sm" onClick={() => onChoose("latest")}>Use the newer one</button>
        <button type="button" className="btn btn-a btn-sm" onClick={() => onChoose("mine")}>Use mine</button>
      </div>
    </div>
  );
}

/** Pressing anything in it closes it. */
function More({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger type="button" className="tk-go tk-dots" aria-label="More actions" title="More actions"><Icon n="dots" /></PopoverTrigger>
      <PopoverContent align="end" className="tk-menu gap-0 p-1" onClick={() => setOpen(false)}>{children}</PopoverContent>
    </Popover>
  );
}

/** A ticket that does not exist yet. */
export function NewTicketPage({ projectKey }: { projectKey: string }) {
  const userId = authClient.useSession().data?.user.id ?? "";
  const { projects, loading, error } = useProjects();
  if (error) return <Failed what="your projects" />;
  if (loading || !userId) return <Loading />;
  const page = projects.find((p) => p.key === projectKey);
  if (!page) return <Note title="Project not found" text={`There is no project with the code ${projectKey}.`} />;
  return <NewTicket page={page} userId={userId} projects={projects} />;
}

function NewTicket({ page, userId, projects }: { page: ProjectView; userId: string; projects: ProjectView[] }): ReactNode {
  const projectKey = page.key;
  const router = useRouter();
  const { toast } = useFern();
  const id = useId();
  const title = useRef<HTMLTextAreaElement>(null);
  const [writing, setWriting] = useState(true);
  const [form] = useState(() => openNewTicket({ store: localStorage, userId, project: page, projects }));
  const { draft, restored, busy, needsTitle, message, unkept, round } = useSyncExternalStore(form.subscribe, form.getView, form.getView);
  const { tickets, add } = useTickets(draft.key);
  const pages = usePageTree().rows;
  // By id: another project may have the code by now, and the person has to pick where the ticket goes.
  const project = projects.find((p) => p.id === draft.projectId);

  // Next keeps a page you left mounted but hidden: its effects stop, and run again when it is shown.
  const shown = useRef(false);
  useEffect(() => {
    shown.current = true;
    return () => { shown.current = false; };
  }, []);

  const create = async () => {
    const made: TicketRef | null = await form.create(add);
    if (made) {
      toast(`${refOf(made)} created`);
      // Replaced, so that Back goes to the board and not to an empty form. Not when the person has gone elsewhere meanwhile.
      if (shown.current) router.replace(`/projects/${made.key}/${made.number}`);
    } else if (shown.current && form.getView().needsTitle) title.current?.focus();
  };
  const createRef = useRef(create);
  const now = useRef({ page, projects });
  useEffect(() => {
    createRef.current = create;
    now.current = { page, projects };
  });

  useEffect(() => {
    form.open(now.current.page, now.current.projects);
    title.current?.focus();
    const save = (e: KeyboardEvent) => {
      if (!isSaveShortcut(e)) return;
      e.preventDefault();
      if (!e.repeat) void createRef.current();
    };
    document.addEventListener("keydown", save);
    return () => document.removeEventListener("keydown", save);
  }, [form, projectKey]);

  const patch = async ({ type, ...fields }: Partial<Fields> & { type?: TicketType }) => {
    // Read from the form, as Undo may call this long after it was drawn.
    const next = { ...form.getView().draft.fields, ...fields };
    // An empty field is not part of the draft, so that emptying everything leaves none.
    for (const key of Object.keys(next) as (keyof Fields)[]) if (key === "priority" ? !next.priority : !isSet(next, key as FieldKey)) delete next[key];
    form.update({ ...(type ? { type } : {}), fields: next });
    return true;
  };
  const discard = () => {
    const undo = form.discard();
    toast("Draft discarded", () => { if (!undo()) toast("There is another draft now, so the old one was not brought back."); });
    router.push(`/projects/${projectKey}`);
  };

  return (
    <div className="page tk">
      <div className="pg-bar"><Crumbs projectKey={draft.key} project={project} last="New ticket" /></div>
      <div className="tk-cols">
        <section className="tk-main" aria-label="New ticket">
          <h1 className="tk-new">New ticket</h1>
          {restored && <p className="tk-note" role="status">Your draft is back{draft.key !== projectKey && project ? `. It is for ${project.name}` : ""}.</p>}
          {unkept && <p className="tk-err" role="status">This draft is not kept in your browser, because another tab holds one or storage is off. Create the ticket before you close this page.</p>}
          <TitleBox focusRef={title} value={draft.title} onChange={(text) => form.update({ title: text })} invalid={needsTitle} describedBy={`${id}-title`} disabled={busy} />
          {needsTitle && <p className="tk-err" id={`${id}-title`} role="alert">Give it a title first.</p>}
          <MarkdownField value={draft.description} type={draft.type} writing={writing} onWriting={setWriting} disabled={busy} onChange={(description) => form.update({ description })} />
          {message && <p className="tk-err" role="alert">{message}</p>}
          <div className="tk-acts">
            <button type="button" className="btn btn-a" disabled={busy} aria-busy={busy} onClick={() => void create()}>{busy ? "Creating…" : "Create ticket"}</button>
            <button type="button" className="btn btn-s" disabled={busy} onClick={() => { if (form.retryKeep()) router.push(`/projects/${draft.key}`); }}>Keep as draft</button>
            <button type="button" className="btn btn-s tk-end" disabled={busy} onClick={discard}>Discard</button>
          </div>
        </section>
        <aside className="tk-side" aria-label="Ticket details">
          <fieldset disabled={busy} className="tk-set" key={round}>
            <div className="tk-field">
              <label htmlFor={`${id}-project`}>Project</label>
              <Choice<string>
                id={`${id}-project`} className="tk-pick" value={project?.id ?? null} placeholder="Choose a project" disabled={busy}
                options={projects.filter((p) => !p.parked || p.id === draft.projectId || p.id === page.id).map((p) => ({ value: p.id, label: p.name }))}
                onChange={(picked) => {
                  const to = projects.find((p) => p.id === picked);
                  if (to) form.update({ key: to.key, projectId: to.id });
                }}
              />
            </div>
            <TicketFields drafting self={{ key: draft.key }} status={draft.status} type={draft.type} values={draft.fields} tickets={project ? tickets : []} pages={pages} showOnToday={draft.showOnToday} onStatus={({ status }) => form.update({ status })} onToday={(showOnToday) => form.update({ showOnToday })} onPatch={patch} />
          </fieldset>
        </aside>
      </div>
    </div>
  );
}
