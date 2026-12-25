"use client";

import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { trackOpenPage, untrackOpenPage, type OpenPage } from "@/lib/fern/open-pages";
import { isSaveShortcut } from "@/lib/fern/save-shortcut";
import { hasSignedOut } from "@/lib/fern/ticket-drafts";
import { draftField, readField, typedField, type TypedKey } from "@/lib/fern/ticket-fields";
import { issueNumber, prNumber, type TicketFields as Fields } from "@/lib/fern/tickets";
import { Icon } from "../../icon";
import { useFern } from "../../store";

/** A field's name with its control beside it. */
export function Row({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return (
    <div className="tk-row">
      <label id={`${id}-l`} htmlFor={id}>{label}</label>
      <div className="tk-cell">{children}</div>
    </div>
  );
}

const isUrl = (field: TypedKey) => field === "prUrl" || field === "issueUrl" || field === "linkUrl";
const goLabel = (field: TypedKey, url: string) =>
  field === "prUrl" ? `Open pull request #${prNumber(url)}` : field === "issueUrl" ? `Open issue #${issueNumber(url)}` : "Open link";

type Patch = Partial<Fields>;

/** What is typed here stays on screen until it is saved, also when it was refused or the connection failed. */
export function TypedField({ id, field, ticket, label, value, placeholder, drafting, deleted, onPatch }: {
  id: string; field: TypedKey; /** What the ticket is called. */ ticket: string; label: string; value: string; placeholder?: string; drafting: boolean; deleted?: RefObject<boolean>;
  onPatch: (patch: Patch) => Promise<boolean>;
}) {
  const { toast } = useFern();
  const [text, setText] = useState<string | null>(null);
  const [problem, setProblem] = useState("");
  /** What is typed and not saved. Its own ref, as leaving the page has to see the latest. */
  const typed = useRef<string | null>(null);
  const sending = useRef<{ text: string; done: Promise<void> } | null>(null);
  const props = useRef({ value, onPatch, label, toast, deleted });
  useEffect(() => { props.current = { value, onPatch, label, toast, deleted }; });

  const type = (next: string | null) => {
    typed.current = next;
    setText(next);
    setProblem("");
  };

  const save = async (): Promise<void> => {
    const mine = typed.current;
    if (mine === null) return;
    if (sending.current?.text === mine) return sending.current.done;
    const read = readField(field, mine);
    if (!read.ok) return setProblem(read.message);
    if (drafting) return; // the draft has it already
    if (typedField({ [field]: read.value }, field) === props.current.value) return type(null);
    const done = send(mine, { [field]: read.value });
    sending.current = { text: mine, done };
    return done;
  };
  const send = async (mine: string, patch: Patch) => {
    const ok = await props.current.onPatch(patch);
    if (sending.current?.text === mine) sending.current = null;
    if (typed.current !== mine) return; // typed on meanwhile
    if (ok) type(null);
    else setProblem("Not saved yet. Your text is still here.");
  };
  const saveNow = useRef(save);
  useEffect(() => { saveNow.current = save; });

  // Leaving a field saves it. So do leaving the page, hiding the tab and Ctrl+S, which do not take the cursor out.
  useEffect(() => {
    const leave = () => void saveNow.current();
    const hide = () => { if (document.visibilityState === "hidden") leave(); };
    const key = (e: KeyboardEvent) => { if (isSaveShortcut(e)) leave(); };
    const warn = (e: BeforeUnloadEvent) => { if (!hasSignedOut() && !drafting && typed.current !== null) e.preventDefault(); };
    document.addEventListener("visibilitychange", hide);
    document.addEventListener("keydown", key);
    window.addEventListener("pagehide", leave);
    window.addEventListener("beforeunload", warn);
    // Nothing sends this by itself, so sign-out saves it, and asks first when that did not work.
    const page: OpenPage = {
      title: () => `${ticket} ${props.current.label}`,
      hasUnsaved: () => !drafting && typed.current !== null,
      flush: () => saveNow.current(),
      needsPerson: () => true,
      unstored: () => typed.current ?? "",
    };
    trackOpenPage(id, page);
    return () => {
      untrackOpenPage(id, page);
      document.removeEventListener("visibilitychange", hide);
      document.removeEventListener("keydown", key);
      window.removeEventListener("pagehide", leave);
      window.removeEventListener("beforeunload", warn);
      // There is nothing to save to, and a message would take the place of the Undo.
      if (props.current.deleted?.current) return;
      leave();
      // Next may drop the page once it is hidden, and the text with it.
      const read = !drafting && typed.current !== null ? readField(field, typed.current) : null;
      if (read && !read.ok) props.current.toast(`${props.current.label} was not saved. ${read.message}.`);
    };
  }, [drafting, field, id, ticket]);

  const shown = text ?? value;
  return (
    <Row id={id} label={label}>
      <input
        id={id}
        className="tk-flat tk-flat-in"
        type={isUrl(field) ? "url" : "text"}
        value={shown}
        placeholder={placeholder ?? "None"}
        autoComplete="off"
        spellCheck={field === "environment"}
        aria-invalid={problem ? true : undefined}
        aria-describedby={problem ? id + "-err" : undefined}
        onChange={(e) => { type(e.target.value); if (drafting) void onPatch(draftField(field, e.target.value)); }}
        onBlur={() => void save()}
        onKeyDown={(e) => { if (e.key === "Enter") void save(); }}
      />
      {isUrl(field) && shown && readField(field, shown).ok && (
        <a className="tk-go" href={shown} target="_blank" rel="noopener noreferrer" aria-label={goLabel(field, shown)} title={goLabel(field, shown)}><Icon n="out" /></a>
      )}
      {problem && <p className="tk-err" id={id + "-err"} role="alert">{problem}</p>}
    </Row>
  );
}
