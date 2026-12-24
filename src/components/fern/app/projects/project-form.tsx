"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { problemField, shownKey, type ProjectField } from "@/lib/fern/project-view";
import { PROJECT_COLORS, projectInputSchema, TICKET_LIMITS, type ProjectView } from "@/lib/fern/tickets";
import { useProjects } from "../../hooks/projects";
import { useFern } from "../../store";
import "./projects.css";

/** In the order of PROJECT_COLORS. */
const COLOR_NAMES = ["Purple", "Blue", "Teal", "Orange", "Pink", "Gold"];

/** Only what was changed by hand, so everything else follows the saved project. */
type Draft = Partial<Record<ProjectField, string>>;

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
    name: which, "aria-invalid": field === which || undefined, "aria-describedby": field === which ? "pj-" + which + "-err" : undefined,
  });
  const said = (which: ProjectField) => field === which && <p className="vault-field-err" id={"pj-" + which + "-err"} role="alert">{problem}</p>;

  // While saving, the list may already hold the project being created.
  const taken = !project && key && !busy ? projects.find((p) => p.key === key) : undefined;
  const wrongKey = !project && key ? projectInputSchema.shape.key.safeParse(key).error?.issues[0].message : undefined;
  const keyNote = field === "key" ? problem
    : project ? "The short code cannot change."
    : taken ? `${key} is already used by ${taken.name}.`
    : wrongKey ?? (key ? `Tickets will be ${key}-1, ${key}-2 and so on.` : "The short code goes in front of each ticket number.");

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setProblem("");
    const fields = { name, color, description, repoUrl };
    const result = project ? await edit(project.key, fields) : await create({ key, ...fields });
    setBusy(false);
    if (!result.ok) {
      setProblem(result.message);
      const at = problemField(result.message);
      if (at) form.current?.querySelector<HTMLElement>(`[name="${at}"]`)?.focus();
      return;
    }
    setDraft({});
    router.push("/projects/" + result.project.key);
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
    if (!Object.keys(draft).length) router.push("/projects");
  };

  return (
    <div className="page pj pj-narrow">
      <h1>{project ? "Edit project" : "New project"}</h1>
      <p className="date">Only the name and short code are needed.</p>
      <form ref={form} onSubmit={(e) => void save(e)} noValidate>
        <div className="pj-two">
          <div className="vault-field">
            <label htmlFor="pj-name">Name</label>
            <input id="pj-name" className="vault-text" {...invalid("name")} value={name} maxLength={TICKET_LIMITS.projectName} placeholder="Recipe box" autoComplete="off" onChange={(e) => change("name", e.target.value)} />
            {said("name")}
          </div>
          <div className="vault-field">
            <label htmlFor="pj-key">Short code</label>
            <input id="pj-key" className="vault-text mono" name="key" aria-invalid={field === "key" || undefined} aria-describedby="pj-key-note" value={key} maxLength={5} placeholder="RCP" autoComplete="off" autoCapitalize="characters" spellCheck={false} disabled={!!project} onChange={(e) => change("key", shownKey("", e.target.value))} />
          </div>
        </div>
        <p id="pj-key-note" className={"vault-field-hint" + (field === "key" || taken || wrongKey ? " err" : "")} aria-live="polite">{keyNote}</p>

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
          <label htmlFor="pj-description">What is it for? <i>Optional</i></label>
          <textarea id="pj-description" className="vault-text pj-area" {...invalid("description")} value={description} maxLength={TICKET_LIMITS.projectDescription} rows={3} placeholder="The goal, in your own words" onChange={(e) => change("description", e.target.value)} />
          {said("description")}
        </div>

        <div className="vault-field">
          <label htmlFor="pj-repo">GitHub repo <i>Optional</i></label>
          <input id="pj-repo" type="url" className="vault-text" {...invalid("repoUrl")} value={repoUrl} maxLength={TICKET_LIMITS.url} placeholder="https://github.com/you/recipe-box" onChange={(e) => change("repoUrl", e.target.value)} />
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
            setDraft({});
            toast(`${project.name} deleted`);
            router.replace("/projects");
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
    setBusy(false);
    if (failed) setError(failed);
    else close();
  };
  return (
    <section className="pj-del" aria-label="Delete project">
      <button ref={opener} type="button" className="btn btn-s pj-danger" aria-expanded={asking} onClick={() => (asking ? close() : setAsking(true))}>Delete project</button>
      {asking && (
        <form onSubmit={(e) => void submit(e)} noValidate>
          <p className="pj-del-note">This deletes the project and all its tickets for good.</p>
          <div className="vault-field">
            <label htmlFor="pj-confirm">Type {project.key} to delete it</label>
            <input id="pj-confirm" className="vault-text mono" autoFocus value={typed} maxLength={5} autoComplete="off" autoCapitalize="characters" spellCheck={false} aria-invalid={error ? true : undefined} aria-describedby={error ? "pj-confirm-err" : undefined} onChange={(e) => { setTyped(e.target.value.toUpperCase()); setError(""); }} />
            {error && <p className="vault-field-err" id="pj-confirm-err" role="alert">{error}</p>}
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
