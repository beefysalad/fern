"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { firstProblem, problemField, shownKey, type ProjectField } from "@/lib/fern/project-view";
import { PROJECT_COLORS, projectInputSchema, TICKET_LIMITS, type ProjectView } from "@/lib/fern/tickets";
import { useProjects } from "../../hooks/projects";
import { useFern } from "../../store";
import "./projects.css";

/** In the order of PROJECT_COLORS. */
const COLOR_NAMES = ["Purple", "Blue", "Teal", "Orange", "Pink", "Gold"];

/** Only what was changed by hand, so everything else follows the saved project. */
type Draft = Partial<Record<ProjectField, string>>;

/** Whether this is still the page being shown. A route left behind is kept mounted but hidden, which ends its effects. */
function useShown(onHide?: () => void) {
  const shown = useRef(false);
  const hide = useRef(onHide);
  useEffect(() => {
    hide.current = onHide;
  });
  useEffect(() => {
    shown.current = true;
    return () => {
      shown.current = false;
      hide.current?.();
    };
  }, []);
  return shown;
}

/** The edit page: the form for one project, or why there is none. */
export function EditProject({ projectKey }: { projectKey: string }) {
  const { projects, loading, error } = useProjects();
  // Deleting takes the project out of the list before the page has moved on, so the form holds on to it until then.
  const [leaving, setLeaving] = useState<ProjectView | null>(null);
  useEffect(() => () => setLeaving(null), []);
  const project = projects.find((p) => p.key === projectKey) ?? (leaving?.key === projectKey ? leaving : undefined);

  if (project) return <ProjectForm key={project.id} project={project} onLeaving={setLeaving} />;
  return (
    <div className="page pj pj-narrow">
      {loading ? (
        <div className="vault-skel-bar pj-skel" aria-busy="true" aria-label="Loading your project" />
      ) : (
        <section className="vault-empty" role="alert">
          <p className="vault-empty-t">{error ? "Could not load your project" : "Project not found"}</p>
          <p className="vault-empty-s">{error ? "Check your connection and reload the page." : "It may have been deleted."}</p>
          <Link href="/projects" className="btn btn-s btn-sm vault-retry">Back to Projects</Link>
        </section>
      )}
    </div>
  );
}

export function ProjectForm({ project, onLeaving }: { project?: ProjectView; onLeaving?: (project: ProjectView | null) => void }) {
  const router = useRouter();
  const { toast } = useFern();
  const { projects, create, edit, remove } = useProjects();
  const [draft, setDraft] = useState<Draft>({});
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  // Earlier pages stay in the document, so two forms must not share ids.
  const uid = useId();
  const id = (part: string) => uid + part;
  // A form that was sent stays filled and busy until its page has gone, and is empty when it is next opened.
  const sent = useRef(false);
  const reset = () => {
    sent.current = false;
    setDraft({});
    setBusy(false);
  };
  const shown = useShown(() => {
    if (sent.current) reset();
  });
  /** After saving: move on, unless the person has already gone somewhere else. */
  const leave = (to: string, how: "push" | "replace" = "push") => {
    if (!shown.current) return reset();
    sent.current = true;
    router[how](to);
  };

  const name = draft.name ?? project?.name ?? "";
  const key = project?.key ?? shownKey(name, draft.key);
  const color = draft.color ?? project?.color ?? PROJECT_COLORS[projects.length % PROJECT_COLORS.length];
  const description = draft.description ?? project?.description ?? "";
  const repoUrl = draft.repoUrl ?? project?.repoUrl ?? "";

  const field = problem ? problemField(problem) : null;
  const change = (which: ProjectField, value: string) => {
    setDraft((d) => ({ ...d, [which]: value }));
    // A new name can change the suggested code, so what was said about the code no longer applies.
    if (field === which || field === null || (which === "name" && field === "key")) setProblem("");
  };
  const invalid = (which: ProjectField) => ({
    name: which, "aria-invalid": field === which || undefined, "aria-describedby": field === which ? id(which + "-err") : undefined,
  });
  const said = (which: ProjectField) => field === which && <p className="vault-field-err" id={id(which + "-err")} role="alert">{problem}</p>;

  // While saving, the list may already hold the project being created.
  const taken = !project && key && !busy ? projects.find((p) => p.key === key) : undefined;
  const wrongKey = !project && key ? projectInputSchema.shape.key.safeParse(key).error?.issues[0].message : undefined;
  const keyNote = field === "key" ? problem
    : project ? "The short code cannot change."
    : taken ? `${key} is already used by ${taken.name}.`
    : wrongKey ?? (key ? `Tickets will be ${key}-1, ${key}-2 and so on.` : "The short code goes in front of each ticket number.");

  const fail = (message: string) => {
    setProblem(message);
    const at = problemField(message);
    if (at) form.current?.querySelector<HTMLElement>(`[name="${at}"]`)?.focus();
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const fields = { name, color, description, repoUrl };
    const wrong = project ? null : firstProblem({ key, ...fields });
    if (wrong) return fail(wrong);
    setBusy(true);
    setProblem("");
    // The suggested color counts the projects, so hold it before the new one joins them.
    if (!project) setDraft((d) => ({ ...d, color }));
    const result = project ? await edit(project.key, fields) : await create({ key, ...fields });
    if (!result.ok) {
      setBusy(false);
      fail(result.message);
      return;
    }
    leave("/projects/" + result.project.key);
  };

  const park = async (saved: ProjectView) => {
    const parked = !saved.parked;
    setBusy(true);
    const result = await edit(saved.key, { parked });
    setBusy(false);
    if (!result.ok) return toast(result.message);
    toast(parked ? `${saved.name} parked` : `${saved.name} is back`, () => {
      void edit(saved.key, { parked: !parked }).then((undone) => { if (!undone.ok) toast(undone.message); });
    });
    // Stay when something has been typed and not saved, so it is not lost.
    if (!Object.keys(draft).length && shown.current) router.push("/projects");
  };

  return (
    <div className="page pj pj-narrow">
      <h1>{project ? "Edit project" : "New project"}</h1>
      <p className="date">Only the name and short code are needed.</p>
      <form ref={form} onSubmit={(e) => void save(e)} noValidate>
        <div className="pj-two">
          <div className="vault-field">
            <label htmlFor={id("name")}>Name</label>
            <input id={id("name")} className="vault-text" {...invalid("name")} value={name} maxLength={TICKET_LIMITS.projectName} placeholder="Recipe box" autoComplete="off" onChange={(e) => change("name", e.target.value)} />
            {said("name")}
          </div>
          <div className="vault-field">
            <label htmlFor={id("key")}>Short code</label>
            <input id={id("key")} className="vault-text mono" name="key" aria-invalid={field === "key" || undefined} aria-describedby={id("key-note")} value={key} maxLength={5} placeholder="RCP" autoComplete="off" autoCapitalize="characters" spellCheck={false} disabled={!!project} onChange={(e) => change("key", shownKey("", e.target.value))} />
          </div>
        </div>
        <p id={id("key-note")} className={"vault-field-hint" + (field === "key" || taken || wrongKey ? " err" : "")} aria-live="polite">{keyNote}</p>

        <fieldset className="vault-field pj-colors">
          <legend>Color</legend>
          <div className="pj-hues">
            {PROJECT_COLORS.map((c, i) => (
              <button key={c} type="button" name="color" className="pj-hue" style={{ background: c }} aria-label={COLOR_NAMES[i]} title={COLOR_NAMES[i]} aria-pressed={c === color} onClick={() => change("color", c)} />
            ))}
          </div>
          {said("color")}
        </fieldset>

        <div className="vault-field">
          <label htmlFor={id("description")}>What is it for? <i>Optional</i></label>
          <textarea id={id("description")} className="vault-text pj-area" {...invalid("description")} value={description} maxLength={TICKET_LIMITS.projectDescription} rows={3} placeholder="The goal, in your own words" onChange={(e) => change("description", e.target.value)} />
          {said("description")}
        </div>

        <div className="vault-field">
          <label htmlFor={id("repo")}>GitHub repo <i>Optional</i></label>
          <input id={id("repo")} type="url" className="vault-text" {...invalid("repoUrl")} value={repoUrl} maxLength={TICKET_LIMITS.url} placeholder="https://github.com/you/recipe-box" onChange={(e) => change("repoUrl", e.target.value)} />
          {said("repoUrl")}
        </div>

        {problem && !field && <p className="vault-field-err pj-form-err" role="alert">{problem}</p>}

        <div className="pj-acts">
          <button type="submit" className="btn btn-a" disabled={busy} aria-busy={busy}>{project ? "Save" : "Create project"}</button>
          <Link href={project ? "/projects/" + project.key : "/projects"} className="btn btn-s" onClick={() => { setDraft({}); setProblem(""); }}>Cancel</Link>
          {project && <button type="button" className="btn btn-s pj-end" disabled={busy} onClick={() => void park(project)}>{project.parked ? "Bring back" : "Park project"}</button>}
        </div>
      </form>

      {project && (
        <DeleteProject
          project={project}
          remove={async (typed) => {
            onLeaving?.(project);
            const result = await remove(project.key, typed);
            if (!result.ok) {
              onLeaving?.(null);
              return result.message;
            }
            toast(`${project.name} deleted`);
            leave("/projects", "replace");
            return "";
          }}
        />
      )}
    </div>
  );
}

/** Inline, not a pop-up: typing the code is the confirmation, and there is no way back. `remove` resolves with why it failed, or "". */
function DeleteProject({ project, remove }: { project: ProjectView; remove: (typed: string) => Promise<string> }) {
  const [asking, setAsking] = useState(false);
  const [typed, setTyped] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const uid = useId();
  const close = () => {
    setAsking(false);
    setTyped("");
    setError("");
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || typed !== project.key) return;
    setBusy(true);
    const failed = await remove(typed);
    // After deleting, the panel stays as it is: it goes with the page, and its project no longer exists.
    if (!failed) return;
    setBusy(false);
    setError(failed);
  };
  return (
    <section className="pj-del" aria-label="Delete project">
      <button ref={opener} type="button" className="btn btn-s pj-danger" aria-expanded={asking} onClick={() => (asking ? close() : setAsking(true))}>Delete project</button>
      {asking && (
        <form onSubmit={(e) => void submit(e)} noValidate>
          <p className="pj-del-note">This deletes the project and all its tickets for good.</p>
          <div className="vault-field">
            <label htmlFor={uid + "confirm"}>Type {project.key} to delete it</label>
            <input id={uid + "confirm"} className="vault-text mono" autoFocus value={typed} maxLength={5} autoComplete="off" autoCapitalize="characters" spellCheck={false} aria-invalid={error ? true : undefined} aria-describedby={error ? uid + "confirm-err" : undefined} onChange={(e) => { setTyped(e.target.value.toUpperCase()); setError(""); }} />
            {error && <p className="vault-field-err" id={uid + "confirm-err"} role="alert">{error}</p>}
          </div>
          <div className="pj-acts">
            <button type="submit" className="btn btn-s pj-danger" disabled={busy || typed !== project.key} aria-busy={busy}>Delete for good</button>
            <button type="button" className="btn btn-s" onClick={() => { close(); opener.current?.focus(); }}>Cancel</button>
          </div>
        </form>
      )}
    </section>
  );
}
