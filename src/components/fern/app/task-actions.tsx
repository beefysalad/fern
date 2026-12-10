"use client";

import { useRef } from "react";
import { createPortal } from "react-dom";
import type { Task } from "@/lib/fern/types";
import { Icon, type IconName } from "../icon";
import { useFern } from "../store";
import { useFocusStart } from "../hooks/flow";
import { useSheetFocus } from "./sheet-focus";

/**
 * A phone's task actions: one labelled sheet instead of icon-only buttons on every row.
 * Rendered in a portal because the row animates with a transform, which would trap a fixed sheet inside it.
 */
export function TaskActions({ t, block, live, onClose }: { t: Task; block: boolean; live: boolean; onClose: () => void }) {
  const { blockTask, delTask, openTaskEdit } = useFern();
  const focus = useFocusStart();
  const sheet = useRef<HTMLDivElement>(null);
  useSheetFocus(sheet, onClose);
  const run = (fn: () => void) => () => {
    onClose();
    fn();
  };
  const items: { icon: IconName; label: string; hint: string; fn: () => void; off?: boolean; danger?: boolean }[] = [];
  if (!t.done) {
    items.push({
      icon: "timer",
      label: live ? "Focusing on this task" : "Start focus session",
      hint: live ? "Your timer is running" : focus.busy ? "A session is already running" : "Run a timer on this task",
      fn: () => focus.start(t.id),
      off: focus.busy,
    });
    if (block) items.push({ icon: "cal", label: "Block time on calendar", hint: "Add a work slot for this task", fn: () => blockTask(t.id) });
  }
  items.push({ icon: "tasks", label: "Edit task", hint: "Title, due date, list", fn: () => openTaskEdit(t.id) });
  items.push({ icon: "trash", label: "Delete task", hint: "Removes it for good", fn: () => delTask(t.id), danger: true });
  return createPortal(
    <div className="tsh-scrim" onClick={onClose}>
      <div ref={sheet} className="tsh" role="dialog" aria-modal="true" aria-label="Task actions" tabIndex={-1} onClick={(e) => e.stopPropagation()}>
        <div className="tsh-grab" aria-hidden="true" />
        <div className="tsh-h">
          <p className="tsh-t">{t.title}</p>
          <button type="button" className="icon-btn tsh-x" aria-label="Close" onClick={onClose}>
            <Icon n="x" />
          </button>
        </div>
        {items.map((it) => (
          <button key={it.label} type="button" className={"tsh-a" + (it.danger ? " danger" : "")} disabled={it.off} onClick={run(it.fn)}>
            <span className="tsh-i">
              <Icon n={it.icon} />
            </span>
            <span>
              <b>{it.label}</b>
              <small>{it.hint}</small>
            </span>
          </button>
        ))}
      </div>
    </div>,
    document.body,
  );
}
