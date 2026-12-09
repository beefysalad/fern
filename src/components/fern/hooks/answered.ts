import { addAnswered } from "@/lib/fern/flow";

const KEY = "fern.flow.answered";
const listeners = new Set<() => void>();
// Where an answer is kept when storage is missing or full, so the prompt still goes away for this visit.
let memory = "";

/** The stored list of answered Flow prompts, as text. Empty when there is none or storage cannot be read. */
export function readAnswered(): string {
  try {
    return localStorage.getItem(KEY) ?? memory;
  } catch {
    return memory;
  }
}

export function subscribeAnswered(onChange: () => void): () => void {
  listeners.add(onChange);
  window.addEventListener("storage", onChange);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener("storage", onChange);
  };
}

/** Remembers that the "Did you finish it?" prompt for this session was answered. A convenience only; it may be lost. */
export function markAnswered(sessionId: string): void {
  memory = addAnswered(readAnswered(), sessionId);
  try {
    localStorage.setItem(KEY, memory);
  } catch {}
  listeners.forEach((l) => l());
}
