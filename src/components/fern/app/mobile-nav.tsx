"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, type ReactNode } from "react";
import { NAVMETA } from "@/lib/fern/data";
import type { ViewKey } from "@/lib/fern/types";
import { Icon, type IconName } from "../icon";
import { ThemeToggle } from "../theme";
import { useFern } from "../store";
import { FlowCount } from "./flow-status";
import { useNavData, useSignOut, type NavKey } from "./nav-data";

/** The pages that get a tab on a phone, in order. Everything else lives in the More sheet. */
const TABS: NavKey[] = ["today", "tasks", "calendar", "pages"];

const FOCUSABLE = 'a[href],button:not([disabled]),[tabindex]:not([tabindex="-1"])';

/** The phone's way around: four tabs and More. Replaces the sidebar below 901px; the sidebar itself is untouched above it. */
export function MobileNav({ view, userSlot }: { view: string; userSlot: ReactNode }) {
  const { sideOpen, setSideOpen, leaveForView } = useFern();
  const { counts, sections } = useNavData();
  const shown = sections.flatMap((x) => x.pages);
  const tabs = shown.filter(([k]) => TABS.includes(k));
  const onTab = tabs.some(([k]) => k === view);
  const overdue = Number(counts.today) || 0;
  return (
    <>
      <nav className="mnav" aria-label="Main" data-tour="sidebar">
        {tabs.map(([k, , i]) => {
          const on = view === k && !sideOpen;
          return (
            <Link key={k} href={"/" + k} className={"mnav-t" + (on ? " on" : "")} aria-current={on ? "page" : undefined} onClick={leaveForView} prefetch>
              <span className="mnav-i">
                <Icon n={i as IconName} />
                {k === "today" && overdue > 0 && <b className="mnav-badge" aria-label={`${overdue} due`}>{overdue > 9 ? "9+" : overdue}</b>}
              </span>
              {NAVMETA[k as ViewKey][0]}
            </Link>
          );
        })}
        <button type="button" className={"mnav-t" + (sideOpen || !onTab ? " on" : "")} aria-haspopup="dialog" aria-expanded={sideOpen} onClick={() => setSideOpen(!sideOpen)}>
          <span className="mnav-i">
            <Icon n="dots" />
          </span>
          More
        </button>
      </nav>
      {sideOpen && <MoreSheet view={view} userSlot={userSlot} />}
    </>
  );
}

function MoreSheet({ view, userSlot }: { view: string; userSlot: ReactNode }) {
  const { s, setSideOpen, leaveForView, goList } = useFern();
  const { counts, sections, lists } = useNavData();
  const { signingOut, signOut } = useSignOut();
  const pathname = usePathname();
  const sheet = useRef<HTMLDivElement>(null);
  const close = () => setSideOpen(false);
  const rest = sections.flatMap((x) => x.pages).filter(([k]) => !TABS.includes(k));

  // Moving to another page, or growing past the phone layout, closes the sheet.
  const first = useRef(pathname);
  useEffect(() => {
    if (pathname !== first.current) setSideOpen(false);
  }, [pathname, setSideOpen]);
  useEffect(() => {
    const mq = matchMedia("(min-width: 901px)");
    const h = () => mq.matches && setSideOpen(false);
    mq.addEventListener("change", h);
    return () => mq.removeEventListener("change", h);
  }, [setSideOpen]);

  // A dialog: focus moves in, Tab stays inside, Esc closes, and focus goes back to what opened it.
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null;
    sheet.current?.focus();
    const h = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setSideOpen(false);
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
  }, [setSideOpen]);

  return (
    <div className="mre-scrim" onClick={close}>
      <div ref={sheet} className="mre" role="dialog" aria-modal="true" aria-label="More" tabIndex={-1} onClick={(e) => e.stopPropagation()}>
        <div className="mre-grab" aria-hidden="true" />
        <div className="mre-top">
          <div className="ws">{userSlot}</div>
          <ThemeToggle />
          <button type="button" className="icon-btn mre-x" aria-label="Close" onClick={close}>
            <Icon n="x" />
          </button>
        </div>
        <div className="mre-grid">
          {rest.map(([k, l, i]) => (
            <Link key={k} href={"/" + k} className={"mre-t" + (view === k ? " on" : "")} onClick={leaveForView} prefetch>
              <Icon n={i as IconName} />
              <b>{NAVMETA[k as ViewKey][0] ?? l}</b>
              {k === "flow" ? <FlowCount /> : <span className="cnt">{counts[k] || ""}</span>}
            </Link>
          ))}
          <Link href="/settings" className={"mre-t" + (view === "settings" ? " on" : "")} onClick={leaveForView} prefetch>
            <Icon n="sliders" />
            <b>Settings</b>
            <span className="cnt" />
          </Link>
          <button type="button" className="mre-t" disabled={signingOut} aria-busy={signingOut} onClick={signOut}>
            <Icon n="arrow" />
            <b>Sign out</b>
            <span className="cnt" />
          </button>
        </div>
        <div className="mre-lh">Lists</div>
        <div className="mre-lists">
          {lists.map(({ name, color, open }) => (
            <button key={name} type="button" className={"mre-l" + (view === "tasks" && s.list === name ? " on" : "")} onClick={() => goList(name)}>
              <span className="dot" style={{ background: color }} />
              {name}
              <small>{open}</small>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
