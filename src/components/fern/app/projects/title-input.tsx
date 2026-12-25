"use client";

import { useRef, useState } from "react";
import { refOf, TICKET_LIMITS, type TicketCard } from "@/lib/fern/tickets";

/** `previous` is the title that was there when typing began. When it was not saved this has said why; `latest` is a title written meanwhile. */
export type SaveTitle = (ticket: TicketCard, title: string, previous: string) => Promise<{ ok: true } | { ok: false; latest?: string }>;

/** Enter or leaving it saves, Escape does not. It stays open when the title could not be saved. */
export function TitleInput({ ticket, onSave, onClose }: { ticket: TicketCard; onSave: SaveTitle; onClose: () => void }) {
  const [text, setText] = useState(ticket.title);
  const [saving, setSaving] = useState(false);
  // The list can be read again while typing, so this is not the ticket's title now.
  const previous = useRef(ticket.title);
  const over = useRef(false);
  const busy = useRef(false);
  /** Someone else's title would be replaced, which only Enter may do. */
  const asked = useRef(false);
  const input = useRef<HTMLInputElement>(null);

  const done = (focus: boolean) => {
    over.current = true;
    onClose();
    if (focus) requestAnimationFrame(() => document.getElementById(`title-${ticket.id}`)?.focus());
  };
  const save = async (enter: boolean) => {
    if (busy.current || over.current || (asked.current && !enter)) return;
    const title = text.trim();
    if (!title || title === previous.current) return done(enter);
    busy.current = true;
    setSaving(true);
    const reply = await onSave(ticket, title, previous.current);
    busy.current = false;
    setSaving(false);
    // By now the person may be typing somewhere else.
    if (reply.ok) return done(enter && document.activeElement === input.current);
    if (reply.latest === undefined) return;
    previous.current = reply.latest;
    asked.current = true;
  };

  return (
    <input
      ref={input} className="tl-in" value={text} maxLength={TICKET_LIMITS.title} aria-label={`Title of ${refOf(ticket)}`} autoFocus autoComplete="off" readOnly={saving}
      onChange={(e) => setText(e.target.value)} onBlur={() => void save(false)}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === "Enter") { e.preventDefault(); if (!e.repeat) void save(true); }
        if (e.key === "Escape") { e.preventDefault(); done(true); }
      }}
    />
  );
}
