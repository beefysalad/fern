"use client";

import { useCallback, useSyncExternalStore } from "react";
import type { Assistant } from "@/lib/fern/assistant";
import { createAssistantStore } from "./assistant-store";

const store = createAssistantStore();
let listening = false;

// One window listener for the whole page, added with the first subscriber.
function subscribe(listener: () => void) {
  const off = store.subscribe(listener);
  if (!listening) {
    listening = true;
    window.addEventListener("storage", (e) => e.storageArea === window.localStorage && store.onStorage(e.key));
  }
  return off;
}

/** Which assistant the person uses, shared by every part of the page. The server and first render say Claude Code. */
export function useAssistant(): [Assistant, (a: Assistant) => void] {
  const value = useSyncExternalStore(subscribe, store.get, () => "claude" as const);
  const set = useCallback((a: Assistant) => store.set(a), []);
  return [value, set];
}
