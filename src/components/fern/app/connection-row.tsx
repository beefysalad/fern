"use client";

import type { ReactNode } from "react";

/** One row of a connections list: a button that opens its details just below it, in the page. Open state belongs to the caller. */
export function ConnectionRow({ id, name, meta, access, open, onToggle, children }: {
  id: string;
  name: string;
  meta: string;
  access: string;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  const bodyId = `${id}-body`;
  return (
    <li className="cx-row">
      <button type="button" className="cx-head" aria-expanded={open} aria-controls={bodyId} onClick={onToggle}>
        <span className="cx-tile" aria-hidden="true">{(Array.from(name.trim())[0] ?? "?").toUpperCase()}</span>
        <span className="cx-main">
          <span className="cx-name">{name}</span>
          <span className="cx-meta">{meta}</span>
        </span>
        <span className="cx-acc">{access}</span>
        <svg className="cx-chev" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 8l5 5 5-5" /></svg>
      </button>
      <div id={bodyId} className="cx-body" hidden={!open}>{open ? children : null}</div>
    </li>
  );
}
