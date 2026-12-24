"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { MotionConfig } from "framer-motion";
import { Fragment, useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { NAVMETA } from "@/lib/fern/data";
import { isIntroPage } from "@/lib/fern/intros";
import { openProjectKey } from "@/lib/fern/project-view";
import type { ViewKey } from "@/lib/fern/types";
import { Icon, type IconName } from "../icon";
import { ThemeToggle } from "../theme";
import { ReminderBell } from "../reminder-bell";
import { FlowCount, FlowPill } from "./flow-status";
import { useFern, useHydrated } from "../store";
import { MobileNav } from "./mobile-nav";
import { useNavData, useSignOut } from "./nav-data";
import { Spotlight, TourButton } from "../intro/spotlight";

const COLLAPSE_KEY = "fern.sidebar.collapsed";
const collapseListeners = new Set<() => void>();
const subscribeCollapsed = (cb: () => void) => {
  collapseListeners.add(cb);
  window.addEventListener("storage", cb);
  return () => {
    collapseListeners.delete(cb);
    window.removeEventListener("storage", cb);
  };
};
const readCollapsed = () => {
  try {
    return localStorage.getItem(COLLAPSE_KEY) === "1";
  } catch {
    return false;
  }
};

/** Whether the desktop sidebar is collapsed to icons. Remembered in this browser. */
function useSidebarCollapsed() {
  const collapsed = useSyncExternalStore(subscribeCollapsed, readCollapsed, () => false);
  const set = useCallback((v: boolean) => {
    try {
      localStorage.setItem(COLLAPSE_KEY, v ? "1" : "0");
    } catch {}
    collapseListeners.forEach((l) => l());
  }, []);
  return [collapsed, set] as const;
}

function Sidebar({ view, openKey, userSlot }: { view: string; openKey?: string; userSlot: ReactNode }) {
  const { s, leaveForView, goList } = useFern();
  const { signingOut, signOut } = useSignOut();
  const { counts, sections, lists, projects, showProjects } = useNavData();
  // With one project open, its own link is the highlighted one, as a list is on All tasks.
  const inProject = showProjects && projects.some((p) => p.key === openKey);
  return (
    <aside className="side" id="side" data-tour="sidebar">
      <div className="ws">{userSlot}</div>
      <div className="sgap" />
      {sections.map(({ title, pages }) => (
        <Fragment key={title ?? "top"}>
          {title && (
            <>
              <div className="sgap" />
              <div className="sh">{title}</div>
            </>
          )}
          {pages.map(([k, l, i]) => (
            <Link
              key={k}
              href={"/" + k}
              className={"sbtn" + (view === k && !(k === "tasks" && s.list !== "all") && !(k === "projects" && inProject) ? " on" : "")}
              onClick={leaveForView}
              prefetch
              title={l}
            >
              <Icon n={i as IconName} />
              <span className="lbl">{l}</span>
              {k === "flow" ? <FlowCount /> : <span className="cnt">{counts[k]}</span>}
            </Link>
          ))}
        </Fragment>
      ))}
      <div className="sgap" />
      <div className="sh">Lists</div>
      {lists.map(({ name, color, open }) => (
        <button key={name} className={"sbtn" + (view === "tasks" && s.list === name ? " on" : "")} onClick={() => goList(name)} title={name}>
          <span className="dot" style={{ background: color, margin: "0 4px" }} />
          <span className="lbl">{name}</span>
          <span className="cnt">{open}</span>
        </button>
      ))}
      {showProjects && (
        <>
          <div className="sgap" />
          <div className="sh">Projects</div>
          {projects.map(({ key, name, color, open }) => (
            <Link key={key} href={"/projects/" + key} className={"sbtn pj-nav" + (openKey === key ? " on" : "")} aria-current={openKey === key ? "page" : undefined} onClick={leaveForView} title={name}>
              <span className="dot" style={{ background: color, margin: "0 4px" }} />
              <span className="lbl">{name}</span>
              <span className="cnt">{open}</span>
            </Link>
          ))}
          <Link href="/projects/new" className="sbtn" onClick={leaveForView} title="New project">
            <Icon n="plus" />
            <span className="lbl">New project</span>
          </Link>
        </>
      )}
      <div className="spacer" />
      <Link href="/settings" className={"sbtn" + (view === "settings" ? " on" : "")} onClick={leaveForView} prefetch title="Settings">
        <Icon n="sliders" />
        <span className="lbl">Settings</span>
      </Link>
      <button
        className="sbtn"
        title="Sign out"
        disabled={signingOut}
        aria-busy={signingOut}
        onClick={signOut}
      >
        <Icon n="arrow" />
        <span className="lbl">Sign out</span>
      </button>
    </aside>
  );
}

export function AppShell({ children, userSlot }: { children: ReactNode; userSlot: ReactNode }) {
  const pathname = usePathname();
  const view = pathname.split("/")[1] || "today";
  const openKey = openProjectKey(pathname);
  const hydrated = useHydrated();
  const { s, openPal } = useFern();
  const [collapsed, setCollapsed] = useSidebarCollapsed();
  // Animate the width only after the person toggles it, so a remembered collapsed state does not slide in on page load.
  const [animate, setAnimate] = useState(false);
  const toggleCollapsed = useCallback(() => {
    setAnimate(true);
    setCollapsed(!readCollapsed());
  }, [setCollapsed]);
  const vw = useRef<HTMLDivElement>(null);
  const app = useRef<HTMLDivElement>(null);
  const nm = NAVMETA[view as ViewKey] ?? NAVMETA.tasks;

  // Ctrl or Cmd + \ collapses and expands the sidebar, like Notion.
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "\\") {
        e.preventDefault();
        toggleCollapsed();
      }
    };
    document.addEventListener("keydown", h);
    return () => document.removeEventListener("keydown", h);
  }, [toggleCollapsed]);

  // a new route always starts at the top
  useEffect(() => {
    if (vw.current) vw.current.scrollTop = 0;
    if (app.current) app.current.dataset.fab = "top";
  }, [pathname]);

  // The phone's floating New button follows the scroll: labelled at the top, out of the way while reading down,
  // and back as a small round button when scrolling up. CSS reads data-fab; nothing re-renders.
  useEffect(() => {
    const v = vw.current;
    const a = app.current;
    if (!v || !a) return;
    let last = v.scrollTop;
    const set = (m: string) => {
      if (a.dataset.fab !== m) a.dataset.fab = m;
    };
    const onScroll = () => {
      const t = v.scrollTop;
      const d = t - last;
      if (t < 48) set("top");
      else if (d > 8) set("down");
      else if (d < -8) set("up");
      if (Math.abs(d) > 8 || t < 48) last = t;
    };
    v.addEventListener("scroll", onScroll, { passive: true });
    return () => v.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <div id="app" ref={app} data-fab="top" className={(collapsed ? "collapsed" : "") + (animate ? " animate" : "")}>
      <Sidebar view={view} openKey={openKey} userSlot={userSlot} />
      <div className="main">
        <div className="topbar">
          <button
            className="icon-btn collapse-btn"
            id="collapseBtn"
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-pressed={collapsed}
            title={(collapsed ? "Expand" : "Collapse") + " sidebar (Ctrl \\)"}
            onClick={toggleCollapsed}
          >
            <Icon n="panel" />
          </button>
          <div className="crumb" id="crumb">
            <Icon n={nm[1]} />
            <b>{view === "tasks" && s.list !== "all" ? s.list : nm[0]}</b>
            {isIntroPage(view) && pathname === "/" + view && <TourButton page={view} />}
          </div>
          <div className="r">
            <button className="tb-search" id="openPal" onClick={openPal} data-tour="quick-add">
              <Icon n="search" />
              Quick add<kbd>Ctrl K</kbd>
            </button>
            <FlowPill />
            <ReminderBell />
            <ThemeToggle />
          </div>
        </div>
        <div id="view" ref={vw}>
          <MotionConfig reducedMotion="user">{hydrated ? children : null}</MotionConfig>
        </div>
        <MobileNav view={view} userSlot={userSlot} />
        {hydrated && <Spotlight />}
      </div>
    </div>
  );
}
