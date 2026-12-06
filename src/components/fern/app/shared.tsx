"use client";

import type { Bill, Task } from "@/lib/fern/types";
import { LISTS } from "@/lib/fern/data";
import { dueLabel, fmt, usd } from "@/lib/fern/utils";
import { Icon } from "../icon";
import { useFern } from "../store";
import { useMoney } from "../hooks/money";

export function TaskRow({ t, block = true }: { t: Task; block?: boolean }) {
  const { toggleTask, blockTask, delTask, openTaskEdit } = useFern();
  return (
    <div className={"trow" + (t.done ? " done" : "")}>
      <button className={"chk" + (t.done ? " on" : "")} aria-label={t.done ? "Mark as not done" : "Mark as done"} onClick={() => toggleTask(t.id)}>
        <Icon n="check" />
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
          {t.time != null && (
            <span className="tg warn">
              <Icon n="bell" />
              {fmt(t.time)}
            </span>
          )}
          {t.email && (
            <span className="tg acc">
              <Icon n="mail" />
              From email
            </span>
          )}
        </div>
      </div>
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
    </div>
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
