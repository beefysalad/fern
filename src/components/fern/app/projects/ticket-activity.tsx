"use client";

// What was written about a ticket, and what happened to it.
import { useId, useRef, useState } from "react";
import { assistantLogo } from "@/lib/fern/assistant-logo";
import { keepNoteDraft, noteDraft, noteDraftId } from "@/lib/fern/note-drafts";
import type { Refs } from "@/lib/fern/ticket-refs";
import { refOf, TICKET_LIMITS, type TicketDetail, type TicketHistoryView, type TicketNoteView } from "@/lib/fern/tickets";
import { Icon } from "../../icon";
import { MarkdownPreview } from "./markdown-field";

type Reply = Promise<{ ok: true; ticket: TicketDetail } | { ok: false; message: string }>;
export type NoteActions = {
  addNote: (ticket: TicketDetail, text: string) => Reply;
  editNote: (ticket: TicketDetail, noteId: string, input: { text: string; previous: string }) => Reply;
  removeNote: (ticket: TicketDetail, noteId: string, previous: string) => Reply;
};
type Show = "all" | "notes" | "history";
type Item = { kind: "note"; line: TicketNoteView } | { kind: "history"; line: TicketHistoryView };

const when = (at: string) => new Date(at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const Time = ({ at }: { at: string }) => <time dateTime={at}>{when(at)}</time>;
const who = (line: TicketHistoryView) => (line.actor === "OWNER" ? "You" : line.actorName ?? (line.actor === "GITHUB" ? "Deleted account" : "Assistant"));

/** Who wrote a note: the logo of an assistant Fern knows, which is only a hint, or else a plain mark. */
function Avatar({ note }: { note: TicketNoteView }) {
  const logo = note.actor === "ASSISTANT" ? assistantLogo(note.actorName ?? "") : null;
  const size = logo?.full ? 32 : 20;
  return (
    <span className={"tk-av" + (logo ? (logo.full ? " full" : "") : note.actor === "ASSISTANT" ? " ai" : "")} aria-hidden="true">
      {logo
        // eslint-disable-next-line @next/next/no-img-element -- a small local image; nothing to optimise
        ? <img src={logo.src} alt="" width={size} height={size} />
        : <Icon n={note.actor === "OWNER" ? "pen" : note.actor === "GITHUB" ? "note" : "spark"} />}
    </span>
  );
}

/** A note being written. Its text stays until it is saved, also when saving fails or you look at something else. */
function NoteForm({ draftId, name, start = "", label, action, onSend, onClose }: {
  draftId: string; name: string; start?: string; label: string; action: string; onSend: (text: string, previous: string) => Promise<{ ok: true; stored: string } | { ok: false; message: string }>; onClose?: () => void;
}) {
  const id = useId();
  const [kept] = useState(() => noteDraft(draftId) ?? { text: start, previous: start });
  const [text, setText] = useState(kept.text);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const latest = useRef(kept.text);
  /** The stored note that this text replaces, so that a newer one is never overwritten. */
  const previous = useRef(kept.previous);

  const type = (next: string) => {
    latest.current = next;
    setText(next);
    setMessage("");
    keepNoteDraft(draftId, name, next === previous.current ? null : next, previous.current);
  };
  const send = async () => {
    if (busy) return;
    const mine = latest.current;
    if (!mine.trim()) return setMessage("Write something first.");
    setBusy(true);
    const reply = await onSend(mine, previous.current);
    setBusy(false);
    if (!reply.ok) return setMessage(`${reply.message.replace(/\.$/, "")}. Your text is still here.`);
    previous.current = reply.stored;
    if (latest.current !== mine) return type(latest.current); // typed on meanwhile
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
  /** The text that was on screen when Delete was pressed. */
  const [asked, setAsked] = useState("");
  const mine = note.actor === "OWNER";

  const save = async (text: string, previous: string) => {
    const reply = await actions.editNote(ticket, note.id, { text, previous });
    return reply.ok ? { ok: true as const, stored: reply.ticket.notes.find((n) => n.id === note.id)?.text ?? text.trim() } : reply;
  };
  const remove = async () => {
    const reply = await actions.removeNote(ticket, note.id, asked);
    if (reply.ok) return;
    setMode("read");
    setMessage(reply.message);
  };

  return (
    <li className="tk-item">
      <Avatar note={note} />
      <div className="tk-item-b">
        <p className="tk-who">
          <b>{who(note)}</b>{note.actor === "GITHUB" && " on GitHub"} <Time at={note.createdAt} />{note.editedAt && " (edited)"}
          {mine && mode === "read" && (
            <span className="tk-item-acts">
              <button type="button" onClick={() => { setMessage(""); setMode("edit"); }}>Edit</button>
              <button type="button" onClick={() => { setMessage(""); setAsked(note.text); setMode("delete"); }}>Delete</button>
            </span>
          )}
        </p>
        <div className="tk-item-t">
          {mode === "edit" ? (
            <NoteForm draftId={draftId} name={refOf(ticket)} start={note.text} label="Edit note" action="Save" onSend={save} onClose={() => setMode("read")} />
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
      <NoteForm draftId={noteDraftId(ticket.id)} name={refOf(ticket)} label="Add a note" action="Add note" onSend={async (text) => { const reply = await actions.addNote(ticket, text); return reply.ok ? { ok: true, stored: "" } : reply; }} />
      <ul className="tk-log">
        {items.map(({ kind, line }) => kind === "note"
          ? <Note key={line.id} note={line} ticket={ticket} refs={refs} actions={actions} />
          : <li key={line.id} className="tk-hist"><span>{line.actor === "ASSISTANT" && <b>{who(line)}: </b>}{line.text}</span><Time at={line.createdAt} /></li>)}
        {!items.length && <li className="tk-quiet-p">{show === "notes" ? "No notes yet." : "Nothing yet."}</li>}
      </ul>
    </section>
  );
}
