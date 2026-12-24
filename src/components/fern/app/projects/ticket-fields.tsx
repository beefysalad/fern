"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, type RefObject } from "react";
import { trackOpenPage, untrackOpenPage, type OpenPage } from "@/lib/fern/open-pages";
import { isSaveShortcut } from "@/lib/fern/save-shortcut";
import { pageTitle, type TreeRow } from "@/lib/fern/page-tree";
import { hasSignedOut } from "@/lib/fern/ticket-drafts";
import { blockerOptions, cleared, draftField, FIELDS, isSet, readField, typedField, type FieldKey, type TypedKey } from "@/lib/fern/ticket-fields";
import { prNumber, refOf, STATUSES, TYPES, type TicketCard, type TicketDetail, type TicketFields as Fields, type TicketPriority, type TicketSize, type TicketStatus, type TicketType } from "@/lib/fern/tickets";
import { Choice, DateChoice } from "../../fields";
import { useFern } from "../../store";

const PRIORITIES: { value: TicketPriority | "NONE"; label: string }[] = [
  { value: "NONE", label: "None" }, { value: "HIGH", label: "High" }, { value: "MEDIUM", label: "Medium" }, { value: "LOW", label: "Low" },
];
const SIZES: { value: TicketSize; label: string }[] = [
  { value: "SMALL", label: "Small, under an hour" }, { value: "MEDIUM", label: "Medium, an evening" }, { value: "LARGE", label: "Large, a few days" },
];

type Patch = Partial<Fields> & { type?: TicketType };
type Props = {
  self: { key: string; number?: number };
  status: TicketStatus;
  type: TicketType;
  values: Partial<Fields>;
  /** The page linked now, which may be in Trash and so not among `pages`. */
  page?: TicketDetail["page"];
  tickets: TicketCard[];
  pages: TreeRow[];
  onStatus: (status: TicketStatus) => void;
  /** Resolves false when it was not saved. */
  onPatch: (patch: Patch) => Promise<boolean>;
  /** A new ticket keeps every keystroke in its draft; an existing one saves a field once you leave it. */
  drafting?: boolean;
  /** True while the page goes away because the ticket was deleted. */
  deleted?: RefObject<boolean>;
};

/** Status, type, priority, and the optional fields that have been added. */
export function TicketFields({ self, status, type, values, page, tickets, pages, onStatus, onPatch, drafting = false, deleted }: Props) {
  const id = useId();
  const { toast } = useFern();
  const [added, setAdded] = useState<FieldKey[]>([]);
  const shown = FIELDS.filter((f) => isSet(values, f.key) || added.includes(f.key));
  const more = FIELDS.filter((f) => !shown.includes(f));
  const idOf = (key: string) => `${id}-${key}`;
  const focus = (key: string) => requestAnimationFrame(() => document.getElementById(idOf(key))?.focus());

  const add = (key: FieldKey) => {
    setAdded((keys) => [...keys, key]);
    focus(key);
  };
  const remove = (key: FieldKey, label: string) => {
    const had = isSet(values, key) ? values[key] : null;
    setAdded((keys) => keys.filter((k) => k !== key));
    focus("add-" + key);
    if (had === null) return;
    void onPatch(cleared(key)).then((ok) => { if (ok) toast(`${label} removed`, () => void onPatch({ [key]: had })); });
  };

  const typed = (key: TypedKey, placeholder?: string) => ({
    id: idOf(key), field: key, ticket: self.number === undefined ? "New ticket" : refOf({ key: self.key, number: self.number }), value: typedField(values, key), placeholder, drafting, deleted, onPatch,
  });
  const control = (key: FieldKey) => {
    switch (key) {
      case "dueDate":
        return <DateChoice id={idOf(key)} className="tk-pick" value={values.dueDate ?? ""} onChange={(ymd) => void onPatch({ dueDate: ymd || null })} />;
      case "size":
        return <Choice<TicketSize> id={idOf(key)} className="tk-pick" value={values.size ?? null} placeholder="Choose" options={SIZES} onChange={(size) => void onPatch({ size })} />;
      case "blockedBy": {
        const options = blockerOptions(tickets, self, values.blockedBy ?? null);
        return (
          <>
            <Choice<number> id={idOf(key)} className="tk-pick" value={values.blockedBy ?? null} placeholder={options.length ? "Choose a ticket" : "No other open tickets"} disabled={!options.length} options={options} onChange={(blockedBy) => void onPatch({ blockedBy })} />
            {values.blockedBy && <p className="tk-note"><Link href={`/projects/${self.key}/${values.blockedBy}`}>Open {self.key}-{values.blockedBy}</Link></p>}
          </>
        );
      }
      case "pageId": {
        const options = pages.map((p) => ({ value: p.id, label: pageTitle(p.title) }));
        if (page && !options.some((o) => o.value === page.id)) options.unshift({ value: page.id, label: pageTitle(page.title) + (page.trashed ? " (in Trash)" : "") });
        return (
          <>
            <Choice<string> id={idOf(key)} className="tk-pick" value={values.pageId ?? null} placeholder={options.length ? "Choose a page" : "No pages yet"} disabled={!options.length} options={options} onChange={(pageId) => void onPatch({ pageId })} />
            {values.pageId && !page?.trashed && <p className="tk-note"><Link href={`/pages/${values.pageId}`}>Open page</Link></p>}
          </>
        );
      }
      default:
        return null;
    }
  };

  return (
    <>
      <div className="tk-two">
        <div className="tk-field">
          <label htmlFor={idOf("status")}>Status</label>
          <Choice<TicketStatus> id={idOf("status")} className="tk-pick" value={status} options={STATUSES} onChange={onStatus} />
        </div>
        <div className="tk-field">
          <label htmlFor={idOf("type")}>Type</label>
          <Choice<TicketType> id={idOf("type")} className="tk-pick" value={type} options={TYPES} onChange={(next) => void onPatch({ type: next })} />
        </div>
      </div>
      <div className="tk-field">
        <label htmlFor={idOf("priority")}>Priority</label>
        <Choice<TicketPriority | "NONE"> id={idOf("priority")} className="tk-pick" value={values.priority ?? "NONE"} options={PRIORITIES} onChange={(next) => void onPatch({ priority: next === "NONE" ? null : next })} />
      </div>

      {shown.map(({ key, label, placeholder }) =>
        key === "dueDate" || key === "size" || key === "blockedBy" || key === "pageId" ? (
          <div className="tk-field" key={key}>
            <div className="tk-field-h">
              <label htmlFor={idOf(key)}>{label}</label>
              <button type="button" aria-label={`Remove ${label}`} onClick={() => remove(key, label)}>Remove</button>
            </div>
            {control(key)}
          </div>
        ) : (
          <TypedField key={key} label={label} {...typed(key, placeholder)} onRemove={() => remove(key, label)} />
        ),
      )}

      {more.length > 0 && (
        <div className="tk-field" role="group" aria-labelledby={idOf("more")}>
          <span className="tk-label" id={idOf("more")}>Add a field</span>
          <div className="tk-more">
            {more.map((f) => <button key={f.key} id={idOf("add-" + f.key)} type="button" onClick={() => add(f.key)}>+ {f.label}</button>)}
          </div>
        </div>
      )}
    </>
  );
}

function LinkNote({ field, value }: { field: TypedKey; value: string }) {
  if ((field !== "prUrl" && field !== "linkUrl") || !value || !readField(field, value).ok) return null;
  return <p className="tk-note"><a href={value} target="_blank" rel="noopener noreferrer">{field === "prUrl" ? `Open PR #${prNumber(value)}` : "Open link"}</a></p>;
}

/** What is typed here stays on screen until it is saved, also when it was refused or the connection failed. */
function TypedField({ id, field, ticket, label, value, placeholder, drafting, deleted, onPatch, onRemove }: {
  id: string; field: TypedKey; /** What the ticket is called. */ ticket: string; label: string; value: string; placeholder?: string; drafting: boolean; deleted?: RefObject<boolean>;
  onPatch: (patch: Patch) => Promise<boolean>; onRemove: () => void;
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
    <div className="tk-field">
      <div className="tk-field-h">
        <label htmlFor={id}>{label}</label>
        <button type="button" aria-label={`Remove ${label}`} onClick={() => { type(null); onRemove(); }}>Remove</button>
      </div>
      <input
        id={id}
        className="tk-in"
        type={field === "prUrl" || field === "linkUrl" ? "url" : "text"}
        value={shown}
        placeholder={placeholder}
        autoComplete="off"
        spellCheck={field === "environment"}
        aria-invalid={problem ? true : undefined}
        aria-describedby={problem ? id + "-err" : undefined}
        onChange={(e) => { type(e.target.value); if (drafting) void onPatch(draftField(field, e.target.value)); }}
        onBlur={() => void save()}
        onKeyDown={(e) => { if (e.key === "Enter") void save(); }}
      />
      {problem ? <p className="tk-err" id={id + "-err"} role="alert">{problem}</p> : <LinkNote field={field} value={shown} />}
      {field === "labels" && !problem && <p className="tk-note">Put a comma between labels.</p>}
    </div>
  );
}
