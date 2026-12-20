"use client";

import { ASSISTANTS, type Assistant } from "@/lib/fern/assistant";

/** Pick Claude Code or Codex. A radio group, so the arrow keys move between the two and Tab lands on the chosen one. */
export function AssistantPicker({ value, onChange }: { value: Assistant; onChange: (a: Assistant) => void }) {
  const move = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const i = ASSISTANTS.findIndex((a) => a.id === value);
    const next = ASSISTANTS[(i + step + ASSISTANTS.length) % ASSISTANTS.length];
    onChange(next.id);
    e.currentTarget.querySelector<HTMLElement>(`[data-assistant="${next.id}"]`)?.focus();
  };
  return (
    <div className="seg" role="radiogroup" aria-label="Assistant" onKeyDown={move}>
      {ASSISTANTS.map((a) => (
        <button
          key={a.id}
          type="button"
          role="radio"
          aria-checked={a.id === value}
          tabIndex={a.id === value ? 0 : -1}
          data-assistant={a.id}
          className={a.id === value ? "on" : ""}
          onClick={() => onChange(a.id)}
        >
          {a.label}
        </button>
      ))}
    </div>
  );
}
