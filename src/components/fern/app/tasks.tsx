"use client";

import type { KeyboardEvent } from "react";
import type { Task, TabKey } from "@/lib/fern/types";
import { openTasks } from "@/lib/fern/utils";
import { Icon } from "../icon";
import { useFern } from "../store";
import { TaskRow } from "./shared";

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
  const { s, setTab, addFromInput } = useFern();
  let ts = s.tasks.filter((t) => s.list === "all" || t.list === s.list);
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
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    const el = e.currentTarget;
    if (e.key === "Enter" && el.value.trim()) {
      addFromInput(el.value, "big");
      el.value = "";
    }
  };
  return (
    <div className="page" key={s.list}>
      <h1>{s.list === "all" ? "Tasks" : s.list}</h1>
      <div className="date">{openTasks(s).length} open across all lists</div>
      <div className="bigadd">
        <Icon n="plus" />
        <input id="bigAdd" placeholder="Add a task. Try: call mom tomorrow 6pm" aria-label="Add a task" onKeyDown={onKey} />
      </div>
      <div className="hint">Dates and times are picked out of what you type. Add a time and it becomes a reminder.</div>
      <div className="tabs" role="tablist">
        {tabs.map(([k, l]) => (
          <button key={k} className={s.tab === k ? "on" : ""} role="tab" onClick={() => setTab(k)}>
            {l}
          </button>
        ))}
      </div>
      {groups.map(([n, a]) => (
        <Group key={n} name={n} arr={a} />
      ))}
      {!any && <div className="empty">Nothing here. Add a task above.</div>}
    </div>
  );
}
