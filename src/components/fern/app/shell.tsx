"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, type ReactNode } from "react";
import { authClient } from "@/lib/auth-client";
import { signOutAndClear } from "../../query-keys";
import { LISTS, NAVMETA } from "@/lib/fern/data";
import type { ViewKey } from "@/lib/fern/types";
import { billsDue, habitDone, openTasks, todayEv } from "@/lib/fern/utils";
import { Icon, type IconName } from "../icon";
import { ThemeToggle } from "../theme";
import { useFern, useHydrated } from "../store";

function Sidebar({ view, initialUserName }: { view: string; initialUserName: string }) {
  const { s, sideOpen, setSideOpen, goView, goList, openPal, toast } = useFern();
  const open = openTasks(s);
  const queryClient = useQueryClient();
  const { data: session } = authClient.useSession();
  const userName = session?.user.name ?? initialUserName;
  const nav: [ViewKey, string, IconName, string | number][] = [
    ["today", "Today", "sun", open.filter((t) => t.due != null && t.due <= 0).length],
    ["inbox", "Inbox", "inbox", s.emails.filter((m) => m.unread).length],
    ["tasks", "All tasks", "tasks", open.length],
    ["calendar", "Calendar", "cal", todayEv(s).length],
    ["habits", "Habits", "flame", s.habits.filter(habitDone).length + "/" + s.habits.length],
    ["money", "Money", "money", billsDue(s).length],
  ];
  return (
    <aside className={"side" + (sideOpen ? " open" : "")} id="side">
      <div className="ws">
        <span className="av">{userName.charAt(0).toUpperCase()}</span>
        {userName}
      </div>
      <button
        className="sbtn"
        id="sideSearch"
        onClick={() => {
          setSideOpen(false);
          openPal();
        }}
      >
        <Icon n="search" />
        Quick add<kbd>Ctrl K</kbd>
      </button>
      <div className="sgap" />
      {nav.map(([k, l, i, c]) => (
        <Link
          key={k}
          href={"/" + k}
          className={"sbtn" + (view === k && !(k === "tasks" && s.list !== "all") ? " on" : "")}
          onClick={() => goView(k)}
          prefetch
        >
          <Icon n={i} />
          {l}
          <span className="cnt">{c}</span>
        </Link>
      ))}
      <div className="sgap" />
      <div className="sh">Lists</div>
      {(Object.entries(LISTS) as [keyof typeof LISTS, string][]).map(([n, c]) => (
        <button key={n} className={"sbtn" + (view === "tasks" && s.list === n ? " on" : "")} onClick={() => goList(n)}>
          <span className="dot" style={{ background: c, margin: "0 4px" }} />
          {n}
          <span className="cnt">{open.filter((t) => t.list === n).length}</span>
        </button>
      ))}
      <div className="spacer" />
      <Link href="/" className="sbtn">
        <Icon n="back" />
        Back to site
      </Link>
      <button
        className="sbtn"
        onClick={() => {
          void signOutAndClear(queryClient)
            .catch(() => toast("Sign-out could not be confirmed. Please try again."))
            .finally(() => {
              queryClient.clear();
              // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- Full reload resets the root FernProvider's private in-memory state.
              window.location.assign("/");
            });
        }}
      >
        <Icon n="arrow" />
        Sign out
      </button>
    </aside>
  );
}

export function AppShell({ children, initialUserName }: { children: ReactNode; initialUserName: string }) {
  const pathname = usePathname();
  const view = pathname.split("/")[1] || "today";
  const hydrated = useHydrated();
  const { s, setSideOpen, sideOpen, openPal } = useFern();
  const vw = useRef<HTMLDivElement>(null);
  const nm = NAVMETA[view as ViewKey] ?? NAVMETA.tasks;

  // a new route always starts at the top
  useEffect(() => {
    if (vw.current) vw.current.scrollTop = 0;
  }, [pathname]);

  return (
    <div id="app">
      <Sidebar view={view} initialUserName={initialUserName} />
      <div className="main">
        <div className="topbar">
          <button className="icon-btn menu-btn" id="menuBtn" aria-label="Open menu" onClick={() => setSideOpen(!sideOpen)}>
            <Icon n="menu" />
          </button>
          <div className="crumb" id="crumb">
            <Icon n={nm[1]} />
            <b>{view === "tasks" && s.list !== "all" ? s.list : nm[0]}</b>
          </div>
          <div className="r">
            <button className="btn btn-s btn-sm" id="openPal" onClick={openPal}>
              <Icon n="plus" />
              Quick add
            </button>
            <ThemeToggle />
          </div>
        </div>
        <div id="view" ref={vw}>
          {hydrated ? children : null}
        </div>
      </div>
    </div>
  );
}
