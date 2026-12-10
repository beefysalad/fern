"use client";

import { useEffect, type RefObject } from "react";

const FOCUSABLE = 'a[href],button:not([disabled]),[tabindex]:not([tabindex="-1"])';

/** For a bottom sheet that is a dialog: focus moves in, Tab stays inside, Esc closes, and focus goes back to what opened it. */
export function useSheetFocus(sheet: RefObject<HTMLElement | null>, onClose: () => void) {
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null;
    sheet.current?.focus();
    const h = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key !== "Tab" || !sheet.current) return;
      const els = [...sheet.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
      if (!els.length) return;
      const a = els[0];
      const z = els[els.length - 1];
      if (e.shiftKey && (document.activeElement === a || document.activeElement === sheet.current)) {
        e.preventDefault();
        z.focus();
      } else if (!e.shiftKey && document.activeElement === z) {
        e.preventDefault();
        a.focus();
      }
    };
    document.addEventListener("keydown", h);
    return () => {
      document.removeEventListener("keydown", h);
      back?.focus?.();
    };
  }, [sheet, onClose]);
}
