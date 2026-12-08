"use client";

import { useEffect, useState, type RefObject } from "react";

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]), [contenteditable="true"]';

/** The controls Tab can reach inside `root`, in order: enabled, and actually shown. */
export function tabbables(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => !el.closest("fieldset:disabled") && el.getClientRects().length > 0);
}

/**
 * Makes an open dialog modal for keyboard and screen reader users (pair it with `aria-modal="true"`):
 * Tab and Shift+Tab stay inside it, and closing it puts focus back on whatever opened it.
 * Each dialog still focuses its own first field and handles Escape itself.
 * A dialog whose field takes focus as it mounts (`autoFocus`) has moved focus before this runs: it passes `opener`,
 * read while rendering, instead (see `useOpener`).
 */
export function useModal(ref: RefObject<HTMLElement | null>, open: boolean, openedFrom?: Element | null): void {
  useEffect(() => {
    if (!open) return;
    const from = openedFrom === undefined ? document.activeElement : openedFrom;
    const opener = from instanceof HTMLElement ? from : null;
    const onKey = (e: KeyboardEvent) => {
      const root = ref.current;
      if (e.key !== "Tab" || !root) return;
      const list = tabbables(root);
      if (!list.length) return e.preventDefault();
      const first = list[0], last = list[list.length - 1];
      const at = document.activeElement;
      if (e.shiftKey ? at === first || !root.contains(at) : at === last || !root.contains(at)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      // Back to the button or row that opened it, if it is still on the page.
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, [ref, open, openedFrom]);
}

/** What had focus when this component first rendered: for a dialog mounted open, the button that opened it. */
export function useOpener(): Element | null {
  const [opener] = useState(() => (typeof document === "undefined" ? null : document.activeElement));
  return opener;
}
