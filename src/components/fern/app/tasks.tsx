"use client";

import { useState } from "react";
import type { Task, TabKey } from "@/lib/fern/types";
import { Icon } from "../icon";
import { useFern } from "../store";
import { Board } from "./board";
import { TaskRow } from "./shared";
import { PageIntro } from "../intro/page-intro";

function Group({ name, arr }: { name: string; arr: Task[] }) {
  if (!arr.length) return null;
  return (
    <div className="grp">
      <h4>
        {name}
        <span>{arr.length}</span>
      </h4>
      {arr.map((t) => (
        <TaskRow key={t.id} t={t} block={!t.done} />
      ))}
    </div>
  );
}

export function TasksView() {
  const { s, setTab, openTaskDialog } = useFern();
  const [view, setView] = useState<"list" | "board">("list");
  const inList = s.tasks.filter((t) => s.list === "all" || t.list === s.list);
  let ts = inList;
  const tabs: [TabKey, string][] = [["all", "All"], ["today", "Today"], ["upcoming", "Upcoming"], ["done", "Completed"]];
  if (s.tab === "today") ts = ts.filter((t) => t.due != null && t.due <= 0);
  if (s.tab === "upcoming") ts = ts.filter((t) => t.due == null || t.due > 0);
  const act = ts.filter((t) => !t.done);
  const dn = ts.filter((t) => t.done);
  const srt = (a: Task[]) => a.sort((x, y) => (x.due ?? 999) - (y.due ?? 999) || (x.time ?? 9999) - (y.time ?? 9999));
  const groups: [string, Task[]][] =
    s.tab === "done"
      ? [["Completed", dn]]
      : [
          ["Overdue", srt(act.filter((t) => t.due != null && t.due < 0))],
          ["Today", srt(act.filter((t) => t.due === 0))],
          ["Upcoming", srt(act.filter((t) => t.due != null && t.due > 0))],
          ["No date", act.filter((t) => t.due == null)],
          ...(s.tab === "all" ? ([["Completed", dn]] as [string, Task[]][]) : []),
        ];
  const any = groups.some(([, a]) => a.length);
  return (
    <div className="page tasks-page" key={s.list}>
      <PageIntro page="tasks" />
      <h1>{s.list === "all" ? "Tasks" : s.list}</h1>
      <div className="date">{inList.filter((t) => !t.done).length} open{s.list === "all" ? " across all lists" : ""}</div>
      <div className="tk-bar">
        {view === "list" ? (
          <div className="tabs" role="tablist" data-tour="tasks-tabs">
            {tabs.map(([k, l]) => (
              <button key={k} className={s.tab === k ? "on" : ""} role="tab" aria-selected={s.tab === k} onClick={() => setTab(k)}>
                {l}
              </button>
            ))}
          </div>
        ) : (
          <div />
        )}
        <div className="tk-right">
          <div className="seg" role="group" aria-label="View" data-tour="tasks-view">
            <button className={view === "list" ? "on" : ""} aria-pressed={view === "list"} onClick={() => setView("list")}>
              <Icon n="menu" />
              List
            </button>
            <button className={view === "board" ? "on" : ""} aria-pressed={view === "board"} onClick={() => setView("board")}>
              <Icon n="tasks" />
              Board
            </button>
          </div>
          <button className="btn btn-a btn-sm" type="button" id="newTask" data-tour="tasks-new" onClick={() => openTaskDialog()}>
            <Icon n="plus" />
            New
          </button>
        </div>
      </div>
      {view === "board" && <Board tasks={inList} />}
      {view === "list" && groups.map(([n, a]) => <Group key={n} name={n} arr={a} />)}
      {view === "list" && !any && <div className="empty">Nothing here yet. Press New to add a task.</div>}
    </div>
  );
}
