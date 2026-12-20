import { parseAssistant, type Assistant } from "@/lib/fern/assistant";

export const ASSISTANT_KEY = "fern.assistant";

/**
 * The picked assistant, shared by everything on the page. It lives in localStorage so it survives a reload and
 * reaches other tabs; if storage is blocked it still works in memory for this page.
 */
export function createAssistantStore(getStorage: () => Storage | null = () => (typeof window === "undefined" ? null : window.localStorage)) {
  let current: Assistant = "claude";
  let loaded = false;
  const listeners = new Set<() => void>();

  const read = (): Assistant | null => {
    try {
      const raw = getStorage()?.getItem(ASSISTANT_KEY);
      return raw == null ? null : parseAssistant(raw);
    } catch {
      return null;
    }
  };
  const load = () => {
    if (loaded) return;
    loaded = true;
    current = read() ?? current;
  };
  const emit = () => listeners.forEach((l) => l());

  return {
    get(): Assistant {
      load();
      return current;
    },
    set(next: Assistant) {
      load();
      const value = parseAssistant(next);
      try {
        getStorage()?.setItem(ASSISTANT_KEY, value);
      } catch {
        // Storage is blocked: keep it in memory.
      }
      if (value !== current) {
        current = value;
        emit();
      }
    },
    /** Another tab changed storage: pick up its value. Pass the event's key, or null when storage was cleared. */
    onStorage(key: string | null) {
      if (key !== null && key !== ASSISTANT_KEY) return;
      loaded = true;
      const next = read() ?? "claude";
      if (next !== current) {
        current = next;
        emit();
      }
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}
