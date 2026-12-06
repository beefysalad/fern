"use client";

import { LayoutGroup, MotionConfig, motion } from "framer-motion";
import { useState } from "react";
import { LISTS } from "@/lib/fern/data";
import type { Task, TaskStatus } from "@/lib/fern/types";
import { dueLabel, fmt } from "@/lib/fern/utils";
import { Icon } from "../icon";
import { useFern } from "../store";

const COLUMNS: { status: TaskStatus; label: string }[] = [
  { status: "NOT_STARTED", label: "Not started" },
  { status: "IN_PROGRESS", label: "In progress" },
  { status: "DONE", label: "Done" },
];

// One spring for every card move: quick, no overshoot, so many moves in a row still feel crisp.
const SPRING = { type: "spring", stiffness: 520, damping: 42, mass: 0.8 } as const;

const sortTasks = (a: Task[]) => [...a].sort((x, y) => (x.due ?? 9999) - (y.due ?? 9999) || (x.time ?? 9999) - (y.time ?? 9999));

function Card({ t, dragging, onDragStart, onDragEnd }: { t: Task; dragging: boolean; onDragStart: () => void; onDragEnd: () => void }) {
  const { toggleTask, openTaskEdit, setTaskStatus } = useFern();
  const idx = COLUMNS.findIndex((c) => c.status === t.status);
  const move = (to: number) => setTaskStatus(t.id, COLUMNS[to].status);
  return (
    <div
      className={"bcard-wrap" + (dragging ? " dragging" : "")}
      draggable
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", t.id);
        onDragStart();
      }}
      onDragEnd={onDragEnd}
    >
      <motion.div
        layout
        layoutId={"card-" + t.id}
        transition={SPRING}
        initial={{ opacity: 0, scale: 0.96 }}
        animate={{ opacity: 1, scale: 1 }}
        style={{ borderRadius: 10 }}
        className={"bcard" + (t.done ? " done" : "")}
        role="button"
        tabIndex={0}
        aria-label={"Edit task: " + t.title}
        onClick={() => openTaskEdit(t.id)}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget) return;
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            openTaskEdit(t.id);
          } else if (e.key === "ArrowRight" && idx < 2) {
            e.preventDefault();
            move(idx + 1);
          } else if (e.key === "ArrowLeft" && idx > 0) {
            e.preventDefault();
            move(idx - 1);
          }
        }}
      >
        <div className="bc-top">
          <button
            className={"chk" + (t.done ? " on" : "")}
            aria-label={t.done ? "Mark as not done" : "Mark as done"}
            onClick={(e) => {
              e.stopPropagation();
              toggleTask(t.id);
            }}
          >
            <Icon n="check" />
          </button>
          <span className="ttitle">{t.title}</span>
        </div>
        {t.description && <div className="tdesc">{t.description}</div>}
        <div className="bc-foot">
          <div className="tmeta">
            <span className="tg">
              <span className="dot" style={{ background: LISTS[t.list] }} />
              {t.list}
            </span>
            {t.due != null && !t.done && <span className={"tg" + (t.due < 0 ? " bad" : "")}>{dueLabel(t.due)}</span>}
            {t.time != null && (
              <span className="tg warn">
                <Icon n="bell" />
                {fmt(t.time)}
              </span>
            )}
          </div>
          <div className="bc-move">
            {idx > 0 && (
              <button aria-label={"Move to " + COLUMNS[idx - 1].label} title={"Move to " + COLUMNS[idx - 1].label} onClick={(e) => { e.stopPropagation(); move(idx - 1); }}>
                <Icon n="chevl" />
              </button>
            )}
            {idx < 2 && (
              <button aria-label={"Move to " + COLUMNS[idx + 1].label} title={"Move to " + COLUMNS[idx + 1].label} onClick={(e) => { e.stopPropagation(); move(idx + 1); }}>
                <Icon n="chevr" />
              </button>
            )}
          </div>
        </div>
      </motion.div>
    </div>
  );
}

/** Kanban board: drag a card to another column (or use the arrows / arrow keys) to change its status. */
export function Board({ tasks }: { tasks: Task[] }) {
  const { setTaskStatus, openTaskDialog } = useFern();
  const [dragId, setDragId] = useState<string | null>(null);
  const [over, setOver] = useState<TaskStatus | null>(null);

  return (
    <MotionConfig reducedMotion="user">
      <LayoutGroup>
        <motion.div layoutScroll className="board">
          {COLUMNS.map((c) => {
            const cards = sortTasks(tasks.filter((t) => t.status === c.status));
            return (
              <section
                key={c.status}
                className={"bcol st-" + c.status.toLowerCase() + (over === c.status ? " over" : "")}
                aria-label={c.label}
                onDragOver={(e) => {
                  if (!dragId) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = "move";
                  if (over !== c.status) setOver(c.status);
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver((o) => (o === c.status ? null : o));
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  const id = e.dataTransfer.getData("text/plain") || dragId;
                  setOver(null);
                  setDragId(null);
                  if (id) setTaskStatus(id, c.status);
                }}
              >
                <h4 className="bcol-h">
                  <span className="bdot" />
                  {c.label}
                  <span className="bcount">{cards.length}</span>
                </h4>
                <div className="bcol-body">
                  {cards.map((t) => (
                    <Card key={t.id} t={t} dragging={dragId === t.id} onDragStart={() => setDragId(t.id)} onDragEnd={() => { setDragId(null); setOver(null); }} />
                  ))}
                  {!cards.length && <div className="bempty">{dragId ? "Drop here" : "Nothing here"}</div>}
                </div>
                {c.status === "NOT_STARTED" && (
                  <button className="badd" type="button" onClick={() => openTaskDialog()}>
                    <Icon n="plus" />
                    New task
                  </button>
                )}
              </section>
            );
          })}
        </motion.div>
      </LayoutGroup>
    </MotionConfig>
  );
}
