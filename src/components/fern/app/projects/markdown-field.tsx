"use client";

import dynamic from "next/dynamic";
import { useId, useLayoutEffect, useRef } from "react";
import { applyFormat, type Format } from "@/lib/fern/markdown-edit";
import { countSteps, setStepAt } from "@/lib/fern/ticket-markdown";
import { addTemplate } from "@/lib/fern/ticket-editor";
import type { Refs } from "@/lib/fern/ticket-refs";
import { TYPES, type TicketType } from "@/lib/fern/tickets";

import { Progress } from "./progress";

// The Markdown reader is large, and writing does not need it.
export const MarkdownPreview = dynamic(() => import("./markdown-preview").then((m) => m.MarkdownPreview), {
  loading: () => <div className="pg-skel tk-skel-md" role="status" aria-label="Loading preview" />,
});

const TOOLS: { format: Format; label: string; show: React.ReactNode }[] = [
  { format: "bold", label: "Bold", show: <b>B</b> },
  { format: "italic", label: "Italic", show: <i>I</i> },
  { format: "code", label: "Code", show: "</>" },
  { format: "heading", label: "Heading", show: "H" },
  { format: "list", label: "List", show: "List" },
  { format: "step", label: "Step to tick off", show: "Step" },
  { format: "link", label: "Link", show: "Link" },
];

/** A ticket's description: written as plain Markdown, or shown as it reads, where steps can be ticked. */
export function MarkdownField({ value, onChange, writing, onWriting, type, describedBy, disabled, refs }: {
  value: string; onChange: (text: string, how: "typed" | "ticked") => void; writing: boolean; onWriting: (writing: boolean) => void;
  type: TicketType; describedBy?: string; disabled?: boolean; refs?: Refs;
}) {
  const steps = countSteps(value);
  const id = useId();
  const area = useRef<HTMLTextAreaElement>(null);
  const selection = useRef<{ from: number; to: number } | null>(null);
  const remember = () => {
    if (area.current) selection.current = { from: area.current.selectionStart, to: area.current.selectionEnd };
  };

  // Text that did not come from typing (a format, a tick merged in) would move the cursor to the end.
  useLayoutEffect(() => {
    const el = area.current;
    if (!el || !selection.current || document.activeElement !== el) return;
    const { from, to } = selection.current;
    if (el.selectionStart !== from || el.selectionEnd !== to) el.setSelectionRange(from, to);
  }, [value]);

  const replace = (text: string, from: number, to: number) => {
    selection.current = { from, to };
    area.current?.focus();
    onChange(text, "typed");
  };
  const format = (which: Format) => {
    const el = area.current;
    if (!el) return;
    const next = applyFormat(value, el.selectionStart, el.selectionEnd, which);
    replace(next.text, next.from, next.to);
  };
  const template = () => {
    const text = addTemplate(value, type);
    replace(text, text.length, text.length);
  };

  return (
    <div className="tk-desc">
      <div className="tk-desc-h">
        {writing ? <label htmlFor={id}>Description</label> : <span className="tk-label">Description</span>}
        {steps && <Progress done={steps.done} total={steps.total} unit="steps" />}
        <div className="seg" role="group" aria-label="Description view">
          <button type="button" className={writing ? "on" : ""} aria-pressed={writing} onClick={() => onWriting(true)}>Write</button>
          <button type="button" className={writing ? "" : "on"} aria-pressed={!writing} onClick={() => onWriting(false)}>Preview</button>
        </div>
      </div>
      {writing ? (
        <div className="tk-ed">
          <div className="tk-tools" role="group" aria-label="Formatting">
            {TOOLS.map((tool) => (
              // Pressing one must not take the cursor out of the text.
              <button key={tool.format} type="button" aria-label={tool.label} title={tool.label} disabled={disabled} onMouseDown={(e) => e.preventDefault()} onClick={() => format(tool.format)}>{tool.show}</button>
            ))}
            <button type="button" className="tk-tpl" disabled={disabled} onMouseDown={(e) => e.preventDefault()} onClick={template}>
              Use {TYPES.find((t) => t.value === type)!.label.toLowerCase()} template
            </button>
          </div>
          <textarea
            ref={area}
            id={id}
            value={value}
            rows={12}
            readOnly={disabled}
            aria-describedby={describedBy}
            placeholder={"Markdown works here: **bold**, lists, `code`, - [ ] steps"}
            onSelect={remember}
            onChange={(e) => { remember(); onChange(e.target.value, "typed"); }}
          />
        </div>
      ) : value.trim() ? (
        <MarkdownPreview source={value} refs={refs} onTick={disabled ? undefined : (line, done) => onChange(setStepAt(value, line, done), "ticked")} />
      ) : (
        <button type="button" className="tk-none" disabled={disabled} onClick={() => onWriting(true)}>No description yet. Add one.</button>
      )}
    </div>
  );
}
