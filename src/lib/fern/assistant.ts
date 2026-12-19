/** The coding assistants Fern can be connected to. */
export type Assistant = "claude" | "codex";

export const ASSISTANTS: readonly { id: Assistant; label: string }[] = [
  { id: "claude", label: "Claude Code" },
  { id: "codex", label: "Codex" },
];

/** Reads a stored or untrusted value as an assistant. Anything unknown is Claude Code. */
export function parseAssistant(value: unknown): Assistant {
  return value === "codex" ? "codex" : "claude";
}
