"use client";

import { useSyncExternalStore } from "react";

const kept = new Map<string, unknown>();
const listeners = new Set<() => void>();
const subscribe = (change: () => void) => {
  listeners.add(change);
  return () => { listeners.delete(change); };
};

/**
 * A choice this browser remembers, drawn as `initial` until the page has loaded. It is kept in memory too, for a browser
 * that refuses storage. `id` "" is for one that cannot be read yet.
 */
export function useKept<T>(id: string, initial: T, read: () => T, write: (value: T) => void): [T, (value: T) => void] {
  const value = useSyncExternalStore(subscribe, () => {
    if (!id) return initial;
    if (!kept.has(id)) kept.set(id, read());
    return kept.get(id) as T;
  }, () => initial);
  return [value, (next) => {
    if (!id) return;
    kept.set(id, next);
    write(next);
    listeners.forEach((change) => change());
  }];
}
