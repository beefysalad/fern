"use client";

import type { Bill, Task } from "@/lib/fern/types";
import { LISTS } from "@/lib/fern/data";
import { dueLabel, fmt, usd } from "@/lib/fern/utils";
import { useState, type ReactNode } from "react";
import { Icon } from "../icon";
import { useFern } from "../store";
import { useMoney } from "../hooks/money";
import { isStarterTask } from "@/lib/fern/starter";
import { focusTally } from "@/lib/fern/flow";
import { motion } from "framer-motion";
import { useFocusStart, useTaskFocus } from "../hooks/flow";
import { TaskActions } from "./task-actions";

export function TaskRow({ t, block = true }: { t: Task; block?: boolean }) {
  const { toggleTask, blockTask, delTask, openTaskEdit } = useFern();
  const focus = useFocusStart();
  const found = useTaskFocus().get(t.id);
  const tally = focusTally(found?.sessions ?? 0, found?.minutes ?? 0);
  // Draw the check only when you tick this row yourself, not each time an already finished row appears.
  const [ticked, setTicked] = useState(false);
  const [menu, setMenu] = useState(false);
  const live = focus.activeTaskId === t.id;
  return (
    <motion.div layout="position" transition={{ type: "spring", stiffness: 420, damping: 36 }} className={"trow" + (t.done ? " done" : "") + (live ? " focusing" : "")} data-tour={!t.done && isStarterTask(t.title) ? "tasks-example" : undefined}>
      <button className={"chk" + (t.done ? " on" : "")} aria-label={t.done ? "Mark as not done" : "Mark as done"} onClick={() => { setTicked(!t.done); toggleTask(t.id); }}>
        {t.done ? (
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <motion.path d="M5 12l5 5L20 7" initial={ticked ? { pathLength: 0 } : false} animate={{ pathLength: 1 }} transition={{ duration: 0.25, ease: "easeOut" }} />
          </svg>
        ) : (
          <Icon n="check" />
        )}
      </button>
      <div
        className="tmain"
        role="button"
        tabIndex={0}
        aria-label={"Edit task: " + t.title}
        onClick={() => openTaskEdit(t.id)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            openTaskEdit(t.id);
          }
        }}
      >
        <span className="ttitle">{t.title}</span>
        {t.description && <div className="tdesc">{t.description}</div>}
        <div className="tmeta">
          {t.list && (
            <span className="tg">
              <span className="dot" style={{ background: LISTS[t.list] }} />
              {t.list}
            </span>
          )}
          {t.status === "IN_PROGRESS" && <span className="tg prog">In progress</span>}
          {t.due != null && !t.done && <span className={"tg" + (t.due < 0 ? " bad" : "")}>{dueLabel(t.due)}</span>}
          {tally && <span className="tg acc">{tally}</span>}
          {t.time != null && (
            <span className="tg warn">
              <Icon n="bell" />
              {fmt(t.time)}
            </span>
          )}
        </div>
      </div>
      {!t.done && (
        <button className="tfocus" disabled={focus.busy} aria-label={(live ? "Focusing on " : "Focus on ") + t.title} title={focus.busy && !live ? "A session is already running" : undefined} onClick={() => focus.start(t.id)}>
          <Icon n="play" />
          <span>{live ? "Focusing" : "Focus"}</span>
        </button>
      )}
      <button type="button" className="tmore" aria-label={"Actions for " + t.title} aria-haspopup="dialog" onClick={() => setMenu(true)}>
        <Icon n="dots" />
      </button>
      {menu && <TaskActions t={t} block={block} live={live} onClose={() => setMenu(false)} />}
      <div className="tact">
        {block && !t.done && (
          <button aria-label="Block time on calendar" title="Block time" onClick={() => blockTask(t.id)}>
            <Icon n="clock" />
          </button>
        )}
        <button aria-label="Delete task" title="Delete" onClick={() => delTask(t.id)}>
          <Icon n="x" />
        </button>
      </div>
    </motion.div>
  );
}

export function BillRow({ b }: { b: Bill }) {
  const { pay } = useMoney();
  return (
    <div className={"brow" + (b.paid ? " paid" : "")}>
      <div className="t">
        {b.name}
        <small style={!b.paid && b.due < 0 ? { color: "var(--bad)" } : undefined}>
          {b.paid ? "Paid" : b.due < 0 ? "Overdue" : "Due " + dueLabel(b.due)}
        </small>
      </div>
      <span className="amt">{usd(b.amt)}</span>
      {!b.paid && (
        <button className="link" onClick={() => pay(b.id)}>
          Pay
        </button>
      )}
    </div>
  );
}

/** The header every page shares: title, one quiet line under it, and the create button at the top right. Extra controls (like week arrows) go in `tools`, before the button. */
export function PageHeader({ title, sub, action, tools }: {
  title: ReactNode;
  sub?: ReactNode;
  action?: { label: string; onClick: () => void; disabled?: boolean; tour?: string; id?: string };
  tools?: ReactNode;
}) {
  return (
    <div className="mn-top">
      <div>
        <h1>{title}</h1>
        {sub !== undefined && <div className="date">{sub}</div>}
      </div>
      {(tools || action) && (
        <div className="mn-top-r">
          {tools}
          {action && (
            <button className="btn btn-a btn-sm" type="button" id={action.id} onClick={action.onClick} disabled={action.disabled} data-tour={action.tour} aria-label={action.label}>
              <Icon n="plus" />
              <span className="mn-top-l">{action.label}</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
