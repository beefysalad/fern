"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { MotionConfig } from "framer-motion";
import { Fragment, useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { saveOpenPages } from "@/lib/fern/open-pages";
import { signOutAndClear } from "../../query-keys";
import { LISTS, NAVMETA, SIDEBAR_NAV } from "@/lib/fern/data";
import { fmtDuration } from "@/lib/fern/sleep";
import { isIntroPage } from "@/lib/fern/intros";
import { sidebarLists } from "@/lib/fern/onboarding";
import { sidebarSections } from "@/lib/fern/sidebar";
import type { ViewKey } from "@/lib/fern/types";
import { openTasks, todayEv } from "@/lib/fern/utils";
import { Icon, type IconName } from "../icon";
import { ThemeToggle } from "../theme";
import { ReminderBell } from "../reminder-bell";
import { FlowCount, FlowPill } from "./flow-status";
import { useFern, useHydrated } from "../store";
import { useHabits } from "../hooks/habits";
import { useMoney } from "../hooks/money";
import { useSleep } from "../hooks/sleep";
import { usePageTree } from "../hooks/pages";
import { useVault } from "../hooks/vault";
import { useAccountDay } from "../hooks/account";
import { useBriefings } from "../hooks/briefings";
import { recentCount } from "@/lib/fern/briefing-page";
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

function Sidebar({ view, userSlot }: { view: string; userSlot: ReactNode }) {
  const { s, sideOpen, leaveForView, goList, toast } = useFern();
  const [signingOut, setSigningOut] = useState(false);
  const open = openTasks(s);
  const { due, doneCount } = useHabits();
  const { money } = useMoney();
  const sleep = useSleep();
  const pageCount = usePageTree().rows.length;
  const vault = useVault();
  // Loading or failed: show no count rather than a misleading 0.
  const vaultCount = vault.loading || vault.error ? "" : vault.items.filter((i) => i.doneAt === null).length;
  const queryClient = useQueryClient();
  const { today, preferences } = useAccountDay();
  const bf = useBriefings();
  // Loading or failed: no count rather than a misleading 0.
  const briefingCount = !bf.loaded || bf.error || !today ? "" : recentCount(bf.briefings, today);
  const counts: Record<(typeof SIDEBAR_NAV)[number][0], string | number> = {
    today: open.filter((t) => t.due != null && t.due <= 0).length,
    pages: pageCount || "",
    briefings: briefingCount,
    vault: vaultCount,
    tasks: open.length,
    calendar: todayEv(s).length,
    flow: "",
    habits: doneCount + "/" + due.length,
    sleep: sleep.summary?.lastNight ? fmtDuration(sleep.summary.lastNight.minutes) : "",
    money: money.bills.filter((b) => !b.paid).length,
  };
  // Today on its own, then Plan and Track, minus the pages switched off in Settings.
  const sections = sidebarSections(preferences.data?.hiddenPages ?? []);
  // The lists picked in onboarding or Settings; all four until preferences load or when none were picked.
  const lists = sidebarLists(preferences.data?.useFor ?? []);
  return (
    <aside className={"side" + (sideOpen ? " open" : "")} id="side" data-tour="sidebar">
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
              className={"sbtn" + (view === k && !(k === "tasks" && s.list !== "all") ? " on" : "")}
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
      {lists.map((n) => [n, LISTS[n]] as const).map(([n, c]) => (
        <button key={n} className={"sbtn" + (view === "tasks" && s.list === n ? " on" : "")} onClick={() => goList(n)} title={n}>
          <span className="dot" style={{ background: c, margin: "0 4px" }} />
          <span className="lbl">{n}</span>
          <span className="cnt">{open.filter((t) => t.list === n).length}</span>
        </button>
      ))}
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
        onClick={() => {
          void (async () => {
            if (signingOut) return;
            setSigningOut(true);
            // Signing out removes this browser's page drafts, so every page with pending changes must reach the server first.
            const unsaved = await saveOpenPages();
            if (unsaved.length) {
              setSigningOut(false);
              toast(`"${unsaved[0]}" has changes that are not saved yet. Open it and check, then sign out.`);
              return;
            }
            try {
              await signOutAndClear(queryClient);
            } catch {
              // Still signed in: stay here and say so, instead of leaving for a page that would bounce back.
              setSigningOut(false);
              toast("Could not sign you out. Check your connection and try again.");
              return;
            }
            // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- Full reload resets the root FernProvider's private in-memory state.
            window.location.assign("/");
          })();
        }}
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
  const hydrated = useHydrated();
  const { s, setSideOpen, sideOpen, openPal } = useFern();
  const [collapsed, setCollapsed] = useSidebarCollapsed();
  // Animate the width only after the person toggles it, so a remembered collapsed state does not slide in on page load.
  const [animate, setAnimate] = useState(false);
  const toggleCollapsed = useCallback(() => {
    setAnimate(true);
    setCollapsed(!readCollapsed());
  }, [setCollapsed]);
  const vw = useRef<HTMLDivElement>(null);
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
  }, [pathname]);

  return (
    <div id="app" className={(collapsed ? "collapsed" : "") + (animate ? " animate" : "")}>
      <Sidebar view={view} userSlot={userSlot} />
      <div className="main">
        <div className="topbar">
          <button className="icon-btn menu-btn" id="menuBtn" aria-label="Open menu" onClick={() => setSideOpen(!sideOpen)}>
            <Icon n="menu" />
          </button>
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
        {hydrated && <Spotlight />}
      </div>
    </div>
  );
}
