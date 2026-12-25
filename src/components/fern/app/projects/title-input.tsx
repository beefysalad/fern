"use client";

import { useRef } from "react";
import { refOf, TICKET_LIMITS, type TicketCard } from "@/lib/fern/tickets";

/** `previous` is the title that was there when typing began. When it was not saved this has said why; `latest` is a title written meanwhile. */
export type SaveTitle = (ticket: TicketCard, title: string, previous: string) => Promise<{ ok: true } | { ok: false; latest?: string }>;

/** A title being typed. The list holds it, so that it is still there after its row was out of sight. */
export type TitleDraft = {
  text: string;
  /** The title when typing began. The list can be read again meanwhile, so it may not be the ticket's title now. */
  previous: string;
  saving?: boolean;
  /** Someone else's title would be replaced, which only Enter may do. */
  asked?: boolean;
};

/** Enter or leaving it saves, Escape does not. It stays open when the title could not be saved. `onDraft` with null closes it. */
export function TitleInput({ ticket, draft, onDraft, onSave }: { ticket: TicketCard; draft: TitleDraft; onDraft: (draft: TitleDraft | null) => void; onSave: SaveTitle }) {
  const { text, previous, saving = false, asked = false } = draft;
  // Leaving the page takes the focus away, which must not save again.
  const over = useRef(false);
  const input = useRef<HTMLInputElement>(null);

  const done = (focus: boolean) => {
    over.current = true;
    onDraft(null);
    if (focus) requestAnimationFrame(() => document.getElementById(`title-${ticket.id}`)?.focus());
  };
  const save = async (enter: boolean) => {
    if (saving || over.current || (asked && !enter)) return;
    const title = text.trim();
    if (!title || title === previous) return done(enter);
    onDraft({ ...draft, saving: true });
    const reply = await onSave(ticket, title, previous);
    // By now the person may be typing somewhere else.
    if (reply.ok) return done(enter && document.activeElement === input.current);
    onDraft(reply.latest === undefined ? { ...draft, saving: false } : { text, previous: reply.latest, asked: true });
  };

  return (
    <input
      ref={input} className="tl-in" value={text} maxLength={TICKET_LIMITS.title} aria-label={`Title of ${refOf(ticket)}`} autoFocus autoComplete="off" readOnly={saving}
      onChange={(e) => onDraft({ ...draft, text: e.target.value })} onBlur={() => void save(false)}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === "Enter") { e.preventDefault(); if (!e.repeat) void save(true); }
        if (e.key === "Escape") { e.preventDefault(); if (!saving) done(true); }
      }}
    />
  );
}
