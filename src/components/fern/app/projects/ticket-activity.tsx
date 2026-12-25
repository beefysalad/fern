"use client";

// What was written about a ticket, and what happened to it.
import { useId, useRef, useState } from "react";
import { keepNoteDraft, noteDraft, noteDraftId } from "@/lib/fern/note-drafts";
import type { Refs } from "@/lib/fern/ticket-refs";
import { refOf, TICKET_LIMITS, type TicketDetail, type TicketHistoryView, type TicketNoteView } from "@/lib/fern/tickets";
import { Icon } from "../../icon";
import { MarkdownPreview } from "./markdown-field";

type Reply = Promise<{ ok: true } | { ok: false; message: string }>;
export type NoteActions = {
  addNote: (ticket: TicketDetail, text: string) => Reply;
  editNote: (ticket: TicketDetail, noteId: string, input: { text: string; previous: string }) => Reply;
  removeNote: (ticket: TicketDetail, noteId: string) => Reply;
};
type Show = "all" | "notes" | "history";
type Item = { kind: "note"; line: TicketNoteView } | { kind: "history"; line: TicketHistoryView };

const when = (at: string) => new Date(at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const Time = ({ at }: { at: string }) => <time dateTime={at}>{when(at)}</time>;
const who = (line: TicketHistoryView) => (line.actor === "ASSISTANT" ? line.actorName ?? "Assistant" : "You");

/** A note being written. Its text stays until it is saved, also when saving fails or you look at something else. */
function NoteForm({ draftId, name, start = "", label, action, onSend, onClose }: {
  draftId: string; name: string; start?: string; label: string; action: string; onSend: (text: string) => Reply; onClose?: () => void;
}) {
  const id = useId();
  const [text, setText] = useState(() => noteDraft(draftId) ?? start);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const latest = useRef(text);

  const type = (next: string) => {
    latest.current = next;
    setText(next);
    setMessage("");
    keepNoteDraft(draftId, name, next === start ? null : next);
  };
  const send = async () => {
    if (busy) return;
    const mine = latest.current;
    if (!mine.trim()) return setMessage("Write something first.");
    setBusy(true);
    const reply = await onSend(mine);
    setBusy(false);
    if (!reply.ok) return setMessage(`${reply.message.replace(/\.$/, "")}. Your text is still here.`);
    if (latest.current !== mine) return; // typed on meanwhile
    keepNoteDraft(draftId, name, null);
    if (onClose) onClose();
    else type("");
  };

  return (
    <form className="tk-note-form" onSubmit={(e) => { e.preventDefault(); void send(); }}>
      <textarea
        className="tk-in tk-area" rows={1} aria-label={label} placeholder={onClose ? undefined : "Add a note"} maxLength={TICKET_LIMITS.activity} value={text}
        autoFocus={!!onClose} aria-invalid={message ? true : undefined} aria-describedby={message ? `${id}-err` : undefined}
        onChange={(e) => type(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void send(); } }}
      />
      {(onClose || text.trim()) && (
        <div className="tk-note-acts">
          <button className="btn btn-a btn-sm" aria-busy={busy}>{action}</button>
          {onClose && <button type="button" className="btn btn-s btn-sm" onClick={() => { keepNoteDraft(draftId, name, null); onClose(); }}>Cancel</button>}
        </div>
      )}
      {message && <p className="tk-err" id={`${id}-err`} role="alert">{message}</p>}
    </form>
  );
}

function Note({ note, ticket, refs, actions }: { note: TicketNoteView; ticket: TicketDetail; refs: Refs; actions: NoteActions }) {
  const draftId = noteDraftId(ticket.id, note.id);
  const [mode, setMode] = useState<"read" | "edit" | "delete">(() => (noteDraft(draftId) === null ? "read" : "edit"));
  const [message, setMessage] = useState("");
  /** The note as it was when editing began: what the new text replaces. */
  const [before, setBefore] = useState(note.text);
  const mine = note.actor === "OWNER";

  const remove = async () => {
    const reply = await actions.removeNote(ticket, note.id);
    if (reply.ok) return;
    setMode("read");
    setMessage(reply.message);
  };

  return (
    <li className="tk-item">
      <span className={"tk-av" + (mine ? "" : " ai")} aria-hidden="true"><Icon n={mine ? "pen" : "spark"} /></span>
      <div className="tk-item-b">
        <p className="tk-who">
          <b>{who(note)}</b> <Time at={note.createdAt} />{note.editedAt && " (edited)"}
          {mine && mode === "read" && (
            <span className="tk-item-acts">
              <button type="button" onClick={() => { setBefore(note.text); setMessage(""); setMode("edit"); }}>Edit</button>
              <button type="button" onClick={() => { setMessage(""); setMode("delete"); }}>Delete</button>
            </span>
          )}
        </p>
        {mode === "edit" ? (
          <NoteForm draftId={draftId} name={refOf(ticket)} start={before} label="Edit note" action="Save" onSend={(text) => actions.editNote(ticket, note.id, { text, previous: before })} onClose={() => setMode("read")} />
        ) : (
          <MarkdownPreview source={note.text} refs={refs} />
        )}
        {mode === "delete" && (
          <div className="tk-ask" role="group" aria-label="Delete this note?">
            Delete this note?
            <button type="button" className="btn btn-s btn-sm tk-del" onClick={() => void remove()}>Delete</button>
            <button type="button" className="btn btn-s btn-sm" autoFocus onClick={() => setMode("read")}>Keep</button>
          </div>
        )}
        {message && <p className="tk-err" role="alert">{message}</p>}
      </div>
    </li>
  );
}

export function TicketActivity({ ticket, refs, actions }: { ticket: TicketDetail; refs: Refs; actions: NoteActions }) {
  const id = useId();
  const [show, setShow] = useState<Show>("all");
  const items: Item[] = [
    ...(show === "history" ? [] : ticket.notes.map((line) => ({ kind: "note" as const, line }))),
    ...(show === "notes" ? [] : ticket.history.map((line) => ({ kind: "history" as const, line }))),
  ].sort((a, b) => b.line.createdAt.localeCompare(a.line.createdAt));
  const filters: { value: Show; label: string }[] = [{ value: "all", label: "All" }, { value: "notes", label: ticket.notes.length ? `Notes ${ticket.notes.length}` : "Notes" }, { value: "history", label: "History" }];

  return (
    <section className="tk-sec" aria-labelledby={id}>
      <div className="tk-sec-h">
        <h2 id={id}>Activity</h2>
        <div className="seg" role="group" aria-label="Show">
          {filters.map((f) => <button key={f.value} type="button" className={show === f.value ? "on" : ""} aria-pressed={show === f.value} onClick={() => setShow(f.value)}>{f.label}</button>)}
        </div>
      </div>
      <NoteForm draftId={noteDraftId(ticket.id)} name={refOf(ticket)} label="Add a note" action="Add note" onSend={(text) => actions.addNote(ticket, text)} />
      <ul className="tk-log">
        {items.map(({ kind, line }) => kind === "note"
          ? <Note key={line.id} note={line} ticket={ticket} refs={refs} actions={actions} />
          : <li key={line.id} className="tk-hist"><span>{line.actor === "ASSISTANT" && <b>{who(line)}: </b>}{line.text}</span><Time at={line.createdAt} /></li>)}
        {!items.length && <li className="tk-quiet-p">{show === "notes" ? "No notes yet." : "Nothing yet."}</li>}
      </ul>
    </section>
  );
}
