"use client";

import type { ReactNode } from "react";
import type { AssistantLogo } from "@/lib/fern/assistant-logo";

/** One row of a connections list: a button that opens its details just below it, in the page. Open state belongs to the caller. */
export function ConnectionRow({ id, name, logo, meta, access, open, onToggle, children }: {
  id: string;
  name: string;
  /** A display hint only; without it the tile shows the first letter. */
  logo?: AssistantLogo | null;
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
        <span className={"cx-tile" + (logo ? (logo.full ? " cx-tile-full" : " cx-tile-logo") : "")} aria-hidden="true">
          {logo ? (
            // eslint-disable-next-line @next/next/no-img-element -- a small local image; nothing to optimise
            <img src={logo.src} alt="" width={logo.full ? 36 : 22} height={logo.full ? 36 : 22} />
          ) : (
            (Array.from(name.trim())[0] ?? "?").toUpperCase()
          )}
        </span>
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
