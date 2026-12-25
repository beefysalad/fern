"use client";

import { useEffect, useRef, useState } from "react";
import { quickAdd } from "@/lib/fern/ticket-view";
import { WORK_TYPES, type TicketType } from "@/lib/fern/tickets";
import { Choice } from "../../fields";

/** Null once it is added, or the sentence that says why not. */
export type AddLine = (line: { title: string; type: TicketType }) => Promise<string | null>;

/** A title, typed where the ticket will be. It stays open for the next one. */
export function Compose({ column, type: first, onAdd, onClose }: { column: string; type?: TicketType; onAdd: AddLine; onClose: () => void }) {
  const [text, setText] = useState("");
  const [type, setType] = useState<TicketType>(first ?? "IDEA");
  const [adding, setAdding] = useState(false);
  const [problem, setProblem] = useState("");
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { box.current?.focus(); }, []);
  const line = quickAdd(text, type);

  const add = async () => {
    if (!line || adding) return;
    setAdding(true);
    setProblem("");
    const refused = await onAdd(line);
    setAdding(false);
    if (refused) return setProblem(refused);
    // What was typed meanwhile is the next one.
    setText((now) => (now === text ? "" : now));
    box.current?.focus();
  };

  return (
    <form
      className="bcomp" aria-label={`New ticket in ${column}`}
      onSubmit={(e) => { e.preventDefault(); void add(); }}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || !e.currentTarget.contains(e.target as Node)) return;
        e.stopPropagation();
        onClose();
      }}
    >
      <textarea
        ref={box} rows={2} value={text} placeholder="What needs doing?" aria-label="Title" aria-invalid={!!problem || undefined}
        onChange={(e) => { setText(e.target.value.replace(/\n/g, " ")); setProblem(""); }}
        onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); void add(); } }}
      />
      {problem && <p className="bcomp-err" role="alert">{problem}</p>}
      <div>
        <Choice<TicketType> className="bcomp-type" ariaLabel="Type" size="sm" value={line?.type ?? type} options={WORK_TYPES} onChange={setType} />
        <button type="button" className="btn btn-sm bcomp-no" onClick={onClose}>Cancel</button>
        <button type="submit" className="btn btn-a btn-sm" aria-disabled={!line || adding || undefined}>{adding ? "Adding…" : "Add"}</button>
      </div>
    </form>
  );
}
