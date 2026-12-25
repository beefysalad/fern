"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { authClient } from "@/lib/auth-client";
import { openNewTicket } from "@/lib/fern/new-ticket";
import { isSaveShortcut } from "@/lib/fern/save-shortcut";
import { isSet, type FieldKey } from "@/lib/fern/ticket-fields";
import { refOf, TYPES, type ProjectView, type TicketFields as Fields, type TicketRef, type TicketType } from "@/lib/fern/tickets";
import { Choice } from "../../fields";
import { usePageTree } from "../../hooks/pages";
import { useProjects } from "../../hooks/projects";
import { useTickets } from "../../hooks/tickets";
import { useFern } from "../../store";
import { MarkdownField } from "./markdown-field";
import { TicketFields } from "./ticket-fields";
import { Crumbs, Failed, Loading, Note, TitleBox } from "./ticket-parts";
import "./ticket.css";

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

  const [another, setAnother] = useState(false);
  const create = async () => {
    const made: TicketRef | null = await form.create(add);
    if (made && another && shown.current) {
      toast(`${refOf(made)} created`);
      form.again();
      setWriting(true);
      title.current?.focus();
    } else if (made) {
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
          <div className="tk-field" role="group" aria-labelledby={`${id}-type`}>
            <span className="tk-label" id={`${id}-type`}>Type</span>
            <div className="tk-types">
              {TYPES.map((t) => <button key={t.value} type="button" disabled={busy} aria-pressed={draft.type === t.value} onClick={() => form.update({ type: t.value })}>{t.label}</button>)}
            </div>
          </div>
          <MarkdownField value={draft.description} type={draft.type} writing={writing} onWriting={setWriting} disabled={busy} onChange={(description) => form.update({ description })} />
          {message && <p className="tk-err" role="alert">{message}</p>}
          <div className="tk-acts">
            <button type="button" className="btn btn-a" disabled={busy} aria-busy={busy} onClick={() => void create()}>{busy ? "Creating…" : "Create ticket"}</button>
            <button type="button" className="btn btn-s" disabled={busy} onClick={() => { if (form.retryKeep()) router.push(`/projects/${draft.key}`); }}>Keep as draft</button>
            <button type="button" className="btn btn-s" disabled={busy} onClick={discard}>Discard</button>
            <label className="tk-again"><input type="checkbox" checked={another} onChange={(e) => setAnother(e.target.checked)} />Create another</label>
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
