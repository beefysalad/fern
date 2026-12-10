"use client";

import Link from "next/link";
import { useEffect, useId, useState } from "react";

export type MenuPage = "about" | "developer" | "review" | "changelog" | "privacy" | "terms";

const PAGES: [MenuPage, string, string][] = [["about", "/about", "About"], ["developer", "/developer", "Developer"], ["review", "/review", "Reviews"], ["changelog", "/changelog", "Changelog"]];

/**
 * The phone menu for the public pages, where the inline links are hidden: every page in one list, with Sign in at the
 * bottom. Closes on a link, the dimmed page or Escape, and holds the page still while it is open.
 * `jumps` are places on the current page (the landing page's sections), shown first; `onJump` scrolls to one.
 */
export function MobileMenu({ current, jumps, onJump }: { current?: MenuPage; jumps?: [string, string][]; onJump?: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    const root = document.documentElement;
    const before = root.style.overflow;
    root.style.overflow = "hidden";
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    // The menu is for narrow screens; if the window grows past that, the inline links take over.
    const wide = matchMedia("(min-width: 981px)");
    const grow = () => { if (wide.matches) setOpen(false); };
    document.addEventListener("keydown", key);
    wide.addEventListener("change", grow);
    return () => {
      root.style.overflow = before;
      document.removeEventListener("keydown", key);
      wide.removeEventListener("change", grow);
    };
  }, [open]);

  const close = () => setOpen(false);
  const home = jumps ? null : <Link className="mm-item" href="/" onClick={close}>Home</Link>;

  return (
    <>
      <button type="button" className="icon-btn mm-btn" aria-label={open ? "Close menu" : "Open menu"} aria-expanded={open} aria-controls={id} onClick={() => setOpen((v) => !v)}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          {open ? <path d="M6 6l12 12M18 6 6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
        </svg>
      </button>
      {open && (
        <>
          <div className="mm-scrim" onClick={close} aria-hidden="true" />
          <div className="mm" id={id}>
            {jumps && (
              <>
                <div className="mm-grp">On this page</div>
                {jumps.map(([key, label]) => (
                  <button key={key} type="button" className="mm-item" onClick={() => { close(); requestAnimationFrame(() => onJump?.(key)); }}>{label}</button>
                ))}
                <div className="mm-grp">Fern</div>
              </>
            )}
            {home}
            {PAGES.map(([key, href, label]) => (
              <Link key={key} href={href} className={"mm-item" + (current === key ? " on" : "")} aria-current={current === key ? "page" : undefined} onClick={close}>{label}</Link>
            ))}
            <Link className="btn btn-s mm-signin" href="/auth" onClick={close}>Sign in</Link>
          </div>
        </>
      )}
    </>
  );
}
