"use client";

import { useRouter } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { saveWidgetOrder } from "@/app/actions/preferences";
import { blockTimeForTaskAction, deleteEventAction, saveEventAction } from "@/app/actions/events";
import { createTaskAction, deleteTaskAction, setTaskDoneAction, setTaskStatusAction, updateTaskAction, updateTaskDueAction } from "@/app/actions/tasks";
import { createLedger } from "@/lib/fern/optimistic-ledger";
import { createSnapshotGate } from "@/lib/fern/snapshot-gate";
import { eventWindowFor, reinsertAt } from "@/lib/fern/task-reconcile";
import { createInitialState, DEFAULT_ORDER } from "@/lib/fern/data";
import { addDays, diffDays, utcToZoned } from "@/lib/fern/dates";
import type { CalEvent, EventDraft, FernState, ListName, RepeatKind, Task, TaskStatus, TabKey, ViewKey, WidgetKey } from "@/lib/fern/types";
import { fmt, nextSlot } from "@/lib/fern/utils";
import { toClientEvents } from "@/lib/fern/event-view";

/** false during SSR/hydration, true afterwards. Gates anything that reads the clock. */
export function useHydrated() {
  return useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
}

export function curTheme(): "light" | "dark" {
  const d = document.documentElement.dataset.theme;
  return d === "dark" || d === "light" ? d : matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

/**
 * Applies a theme and remembers it. Where View Transitions are supported it is revealed as a
 * circle growing from `origin` (the click point); otherwise, or with reduced motion, it swaps instantly.
 */
export function setTheme(t: "light" | "dark", origin?: { x: number; y: number }) {
  const root = document.documentElement;
  const flip = () => {
    root.dataset.theme = t;
    try {
      localStorage.setItem("db-theme", t);
    } catch {}
  };
  if (!document.startViewTransition || matchMedia("(prefers-reduced-motion: reduce)").matches || t === curTheme()) {
    flip();
    return;
  }
  const x = origin?.x ?? innerWidth / 2;
  const y = origin?.y ?? 30;
  const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  const vt = document.startViewTransition(flip);
  vt.finished.catch(() => {});
  vt.updateCallbackDone.catch(() => {});
  vt.ready
    .then(() =>
      root.animate(
        { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
        { duration: 700, easing: "cubic-bezier(.22,1,.36,1)", pseudoElement: "::view-transition-new(root)" },
      ),
    )
    .catch(() => {});
}

export const originOf = (e: { clientX: number; clientY: number; currentTarget: HTMLElement }) => {
  const r = e.currentTarget.getBoundingClientRect();
  return { x: e.clientX || r.left + r.width / 2, y: e.clientY || r.top + r.height / 2 };
};

export interface PalItem {
  k: "add" | "nav" | "theme" | "flow";
  label: string;
  hint?: string;
  v?: ViewKey;
  /** For "add": the text typed in the palette, used as the new task's title. */
  title?: string;
}

export function palItems(q: string): PalItem[] {
  const items: PalItem[] = [];
  if (q.trim()) {
    items.push({ k: "add", label: `Add task: "${q.trim()}"`, hint: "Choose a date, time and list", title: q.trim() });
  }
  (
    [
      ["Go to Today", "today"],
      ["Go to Pages", "pages"],
      ["Go to Briefings", "briefings"],
      ["Open Vault", "vault"],
      ["Open Passwords", "passwords"],
      ["Go to Tasks", "tasks"],
      ["Go to Calendar", "calendar"],
      ["Go to Flow", "flow"],
      ["Go to Habits", "habits"],
      ["Go to Sleep", "sleep"],
      ["Go to Money", "money"],
    ] as [string, ViewKey][]
  ).forEach(([l, v]) => {
    if (!q.trim() || l.toLowerCase().includes(q.toLowerCase())) items.push({ k: "nav", label: l, v });
  });
  if (!q.trim() || "start a flow session focus timer pomodoro".includes(q.toLowerCase())) items.push({ k: "flow", label: "Start a Flow session" });
  if (!q.trim() || "toggle theme dark light".includes(q.toLowerCase())) items.push({ k: "theme", label: "Toggle light and dark theme" });
  return items;
}

interface Ctx {
  s: FernState;
  hydrated: boolean;
  toast: (m: string) => void;
  sideOpen: boolean;
  setSideOpen: (v: boolean) => void;
  // navigation helpers
  goView: (v: ViewKey) => void;
  /** For a `<Link>` to a view: what goView does besides navigating, since the link itself navigates. */
  leaveForView: () => void;
  goList: (l: ListName) => void;
  setTab: (t: TabKey) => void;
  // tasks
  /** `after` runs once the task has a saved id, for things that attach to it (such as reminders). `onFail` runs if the task was never created (the save failed, or it was removed while saving). */
  addTask: (o: Partial<Task> & { title: string }, after?: (id: string) => void, onFail?: () => void) => void;
  /** The "new task" dialog: free-written title, optional date and time, and one list. */
  taskDraft: TaskDraft | null;
  openTaskDialog: (title?: string) => void;
  /** Opens the dialog filled in with an existing task, so it can be changed. */
  openTaskEdit: (id: string) => void;
  closeTaskDialog: () => void;
  saveTaskDialog: (o: { title: string; description: string; date: string | null; time: number | null; list: ListName; status: TaskStatus }, after?: (id: string) => void) => void;
  toggleTask: (id: string) => void;
  setTaskStatus: (id: string, status: TaskStatus) => void;
  delTask: (id: string) => void;
  blockTask: (id: string) => void;
  /** Moves a task to another day (days from today), keeping its time. */
  rescheduleTask: (id: string, due: number) => void;
  /** Loads this account's tasks from the server (replaces whatever is in memory). */
  loadTasks: (tasks: Task[], ctx: TaskContext) => void;
  /** Loads this account's calendar events from the server (replaces whatever is in memory). */
  loadEvents: (events: CalEvent[]) => void;
  /** Asks for a fresh server snapshot; it runs now if no task or event write is pending, else once they settle. */
  requestRefresh: () => void;
  /** True while a task or event write is pending or a dialog holds refreshes. */
  snapshotBusy: boolean;
  // calendar
  setWk: (d: number) => void;
  evDraft: (EventDraft & { isNew: boolean }) | null;
  openEvent: (d: EventDraft & { isNew: boolean }) => void;
  closeEvent: () => void;
  saveEvent: (o: EventFields, after?: (id: string) => void) => void;
  deleteEvent: () => void;
  newEvent: () => void;
  // widgets
  reorder: (from: WidgetKey, to: WidgetKey) => void;
  /** Applies a widget order that came from the server, without saving it back. */
  setOrder: (order: WidgetKey[]) => void;
  // palette
  palOpen: boolean;
  openPal: () => void;
  closePal: () => void;
  palRun: (it: PalItem | undefined) => void;
}

/** What the client needs to turn a "due in N days" offset and a list name into server ids and dates. */
/** What the task dialog starts with. With an id it edits that task; without one it makes a new task. */
export type TaskDraft = { id?: string; title: string; description?: string; date?: string | null; time?: number | null; list?: ListName; status?: TaskStatus };
export type TaskContext = { today: string; timeZone: string; listIds: Partial<Record<ListName, string>> };

const FernCtx = createContext<Ctx | null>(null);
/** The toast on screen. Kept apart from FernCtx so showing or hiding a toast re-renders only the toast itself. */
const ToastCtx = createContext<{ msg: string; show: boolean }>({ msg: "", show: false });
export const useToastState = () => useContext(ToastCtx);
export function useFern() {
  const c = useContext(FernCtx);
  if (!c) throw new Error("useFern outside provider");
  return c;
}

const KIND_UP = { meeting: "MEETING", focus: "FOCUS", personal: "PERSONAL" } as const;

type TaskFields = Pick<Task, "done" | "status" | "due" | "time" | "title" | "description" | "list">;
const taskFieldsOf = (t: Task): TaskFields => ({ done: t.done, status: t.status, due: t.due, time: t.time, title: t.title, description: t.description, list: t.list });

type EventFields = { title: string; start: number; dur: number; kind: EventDraft["kind"]; url?: string; repeat?: RepeatKind; until?: string };

export function FernProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const hydrated = useHydrated();
  const [gate] = useState(() => createSnapshotGate(() => router.refresh()));
  const snapshotBusy = useSyncExternalStore(gate.subscribe, gate.busy, () => false);
  const requestRefresh = useCallback(() => gate.requestRefresh(), [gate]);
  const [ledger] = useState(() => createLedger<TaskFields>());
  const [s, setS] = useState<FernState>(() => ({ ...createInitialState(), habits: [], money: { tx: [], bills: [], subs: [] } }));
  const uid = useRef(100);
  const nextId = () => ++uid.current;

  /* widget order is saved to the account; this ref holds the last order the server knows about */
  const savedOrder = useRef(JSON.stringify(DEFAULT_ORDER));
  const setOrder = useCallback((order: WidgetKey[]) => {
    savedOrder.current = JSON.stringify(order);
    setS((p) => ({ ...p, order }));
  }, []);
  useEffect(() => {
    const now = JSON.stringify(s.order);
    if (now === savedOrder.current) return;
    savedOrder.current = now;
    void saveWidgetOrder(s.order).catch(() => {});
  }, [s.order]);

  /* toast */
  const [toastMsg, setToastMsg] = useState("");
  const [toastShow, setToastShow] = useState(false);
  const tt = useRef<ReturnType<typeof setTimeout>>(undefined);
  const toast = useCallback((m: string) => {
    setToastMsg(m);
    setToastShow(true);
    clearTimeout(tt.current);
    tt.current = setTimeout(() => setToastShow(false), 2200);
  }, []);

  const [sideOpen, setSideOpen] = useState(false);

  /* ----- navigation helpers ----- */
  const leaveForView = useCallback(() => {
    setS((p) => ({ ...p, list: "all", tab: "all" }));
    setSideOpen(false);
  }, []);
  const goView = useCallback(
    (v: ViewKey) => {
      leaveForView();
      router.push("/" + v);
    },
    [router, leaveForView],
  );
  const goList = useCallback(
    (l: ListName) => {
      setS((p) => ({ ...p, list: l, tab: "all" }));
      setSideOpen(false);
      router.push("/tasks");
    },
    [router],
  );
  const setTab = useCallback((t: TabKey) => setS((p) => ({ ...p, tab: t })), []);

  /* ----- tasks (saved to the account; the UI updates first, then reconciles) ----- */
  const taskCtx = useRef<TaskContext>({ today: "", timeZone: "UTC", listIds: {} });
  const sRef = useRef(s);
  useEffect(() => {
    sRef.current = s;
  }, [s]);
  const loadTasks = useCallback(
    (tasks: Task[], ctx: TaskContext) => {
      // A write was pending or started after this snapshot was asked for: it may undo that write, so a fresh one is requested instead.
      if (gate.offerSnapshot() === "discard") return;
      taskCtx.current = ctx;
      setS((p) => ({ ...p, tasks }));
    },
    [gate],
  );

  const patchTask = useCallback((id: string, patch: Partial<Task>) => {
    setS((p) => ({ ...p, tasks: p.tasks.map((x) => (x.id === id ? { ...x, ...patch } : x)) }));
  }, []);
  /** Patches a saved task now and sends `send`. When the last overlapping write for the task settles it shows what the server holds (failed writes undone, successful ones kept). */
  const writeTask = useCallback(
    (t: Task, patch: Partial<TaskFields>, send: Promise<unknown>, failMsg: string, onOk?: () => void) => {
      const token = ledger.begin(t.id, taskFieldsOf(t), (v) => ({ ...v, ...patch }));
      gate.beginWrite();
      patchTask(t.id, patch);
      const settle = (ok: boolean) => {
        const r = ledger.settle(token, ok);
        gate.endWrite(ok);
        if (r) patchTask(t.id, r.value);
        if (!ok) toast(failMsg);
      };
      send.then(
        () => {
          settle(true);
          onOk?.();
        },
        () => settle(false),
      );
    },
    [gate, ledger, patchTask, toast],
  );
  /** The day a task is saved on, in days from today: a time with no day means today. */
  const dueOffset = (t: Pick<Task, "due" | "time">) => (t.time != null && t.due == null ? 0 : t.due);
  const dueDateOf = (due: number | null) => (due == null || !taskCtx.current.today ? undefined : addDays(taskCtx.current.today, due));

  const addTask = useCallback(
    (o: Partial<Task> & { title: string }, after?: (id: string) => void, onFail?: () => void) => {
      const tmp = "tmp-" + ++uid.current;
      let created = false;
      const task: Task = { done: false, status: "NOT_STARTED", time: null, due: null, list: "Personal", ...o, id: tmp };
      setS((p) => ({ ...p, tasks: [task, ...p.tasks] }));
      const due = dueOffset(task);
      let ok = true;
      gate.beginWrite();
      void createTaskAction({
        title: task.title,
        description: task.description,
        listId: taskCtx.current.listIds[task.list],
        dueDate: dueDateOf(due),
        dueTime: due == null ? undefined : (task.time ?? undefined),
        status: task.status,
      })
        .then(async (saved) => {
          // Reconcile anything the person did to the task while it was still saving.
          const now = sRef.current.tasks.find((x) => x.id === tmp);
          setS((p) => ({ ...p, tasks: p.tasks.map((x) => (x.id === tmp ? { ...x, id: saved.id } : x)) }));
          if (!now) {
            await deleteTaskAction(saved.id);
            onFail?.();
          } else {
            created = true;
            after?.(saved.id);
            if (now.status !== task.status) await setTaskStatusAction(saved.id, now.status);
            // A reschedule changes the day and an edit can change the time: either one was never sent.
            const nowDue = dueOffset(now);
            if (nowDue !== due || now.time !== task.time) await updateTaskDueAction(saved.id, { dueDate: dueDateOf(nowDue) ?? null, dueTime: nowDue == null ? null : now.time });
          }
        })
        .catch(() => {
          ok = false;
          setS((p) => ({ ...p, tasks: p.tasks.filter((x) => x.id !== tmp) }));
          toast("Could not save the task. Try again.");
          if (!created) onFail?.();
        })
        .finally(() => gate.endWrite(ok));
    },
    [gate, toast],
  );
  const [taskDraft, setTaskDraft] = useState<TaskDraft | null>(null);
  const openTaskDialog = useCallback((title = "") => setTaskDraft({ title }), []);
  const openTaskEdit = useCallback(
    (id: string) => {
      const t = sRef.current.tasks.find((x) => x.id === id);
      if (!t) return;
      if (id.startsWith("tmp-")) {
        toast("Still saving this task. Try again in a moment.");
        return;
      }
      const { today } = taskCtx.current;
      setTaskDraft({ id, title: t.title, description: t.description ?? "", date: t.due != null && today ? addDays(today, t.due) : null, time: t.time, list: t.list, status: t.status });
    },
    [toast],
  );
  const closeTaskDialog = useCallback(() => setTaskDraft(null), []);
  const saveTaskDialog = useCallback(
    (o: { title: string; description: string; date: string | null; time: number | null; list: ListName; status: TaskStatus }, after?: (id: string) => void) => {
      const title = o.title.trim();
      if (!title || !taskCtx.current.today) return;
      const due = o.date ? diffDays(o.date, taskCtx.current.today) : null;
      const time = o.date ? o.time : null;
      const description = o.description.trim() || undefined;
      const editing = taskDraft?.id;
      setTaskDraft(null);
      if (!editing) {
        addTask({ title, description, due, time, list: o.list, status: o.status, done: o.status === "DONE" }, after);
        toast("Task added");
        return;
      }
      const before = sRef.current.tasks.find((x) => x.id === editing);
      if (!before) return;
      toast("Task updated");
      writeTask(
        before,
        { title, description, due, time, list: o.list, status: o.status, done: o.status === "DONE" },
        updateTaskAction(editing, {
          title,
          description: description ?? null,
          dueDate: o.date,
          dueTime: time,
          listId: taskCtx.current.listIds[o.list] ?? null,
          status: o.status,
        }),
        "Could not update the task. Try again.",
        () => after?.(editing), // only once the task itself has saved
      );
    },
    [addTask, taskDraft, toast, writeTask],
  );
  const toggleTask = useCallback(
    (id: string) => {
      const t = sRef.current.tasks.find((x) => x.id === id);
      if (!t) return;
      const next: TaskStatus = t.done ? "NOT_STARTED" : "DONE";
      if (!t.done) toast("Task completed");
      if (id.startsWith("tmp-")) {
        patchTask(id, { done: !t.done, status: next }); // reconciled when its save finishes
        return;
      }
      writeTask(t, { done: !t.done, status: next }, setTaskDoneAction(id, !t.done), "Could not update the task. Try again.");
    },
    [patchTask, toast, writeTask],
  );
  /** Moves a task to a board column. The checkbox follows: Done is checked, the others are not. */
  const setTaskStatus = useCallback(
    (id: string, status: TaskStatus) => {
      const t = sRef.current.tasks.find((x) => x.id === id);
      if (!t || t.status === status) return;
      if (id.startsWith("tmp-")) {
        patchTask(id, { status, done: status === "DONE" }); // reconciled when its save finishes
        return;
      }
      writeTask(t, { status, done: status === "DONE" }, setTaskStatusAction(id, status), "Could not move the task. Try again.");
    },
    [patchTask, writeTask],
  );
  const delTask = useCallback(
    (id: string) => {
      const index = sRef.current.tasks.findIndex((x) => x.id === id);
      const t = sRef.current.tasks[index];
      setS((p) => ({ ...p, tasks: p.tasks.filter((x) => x.id !== id) }));
      toast("Task deleted");
      if (!t || id.startsWith("tmp-")) return;
      gate.beginWrite();
      deleteTaskAction(id).then(
        () => gate.endWrite(true),
        () => {
          setS((p) => ({ ...p, tasks: reinsertAt(p.tasks, t, index) }));
          toast("Could not delete the task. Try again.");
          gate.endWrite(false);
        },
      );
    },
    [gate, toast],
  );
  const blockTask = useCallback(
    (id: string) => {
      if (!sRef.current.tasks.some((x) => x.id === id)) return;
      if (id.startsWith("tmp-")) {
        toast("Still saving this task. Try again in a moment.");
        return;
      }
      let ok = true;
      gate.beginWrite();
      void blockTimeForTaskAction(id)
        .then((saved) => {
          const { today, timeZone } = taskCtx.current;
          const start = utcToZoned(new Date(saved.startsAt), timeZone);
          const ev: CalEvent = { id: saved.id, title: saved.title, start: start.minutes, dur: 30, day: diffDays(start.ymd, today), kind: "focus", repeat: "none", anchor: diffDays(start.ymd, today) };
          setS((p) => ({ ...p, events: [...p.events, ev] }));
          toast("Blocked " + fmt(start.minutes) + " for this task");
        })
        .catch((e: unknown) => {
          ok = false;
          toast(e instanceof Error && /slot/i.test(e.message) ? "No free 30 minute slot left today" : "Could not block time. Try again.");
        })
        .finally(() => gate.endWrite(ok));
    },
    [gate, toast],
  );
  const rescheduleTask = useCallback(
    (id: string, due: number) => {
      const t = sRef.current.tasks.find((x) => x.id === id);
      if (!t) return;
      toast(due === 1 ? "Moved to tomorrow" : "Task rescheduled");
      if (id.startsWith("tmp-")) {
        patchTask(id, { due }); // reconciled when its save finishes
        return;
      }
      writeTask(t, { due }, updateTaskDueAction(id, { dueDate: dueDateOf(due) ?? null, dueTime: t.time }), "Could not move the task. Try again.");
    },
    [patchTask, toast, writeTask],
  );

  /* ----- calendar ----- */
  const setWk = useCallback((d: number) => setS((p) => ({ ...p, wk: d === 0 ? 0 : p.wk + d })), []);
  const [evDraft, setEvDraft] = useState<(EventDraft & { isNew: boolean }) | null>(null);
  const openEvent = useCallback(
    (d: EventDraft & { isNew: boolean }) => {
      // Not saved yet, so there is nothing to edit or delete: its save would bring it back or overwrite the change.
      if (!d.isNew && d.id?.startsWith("tmp-")) {
        toast("Still saving this event. Try again in a moment.");
        return;
      }
      setEvDraft({ ...d, baseToday: d.baseToday ?? taskCtx.current.today });
    },
    [toast],
  );
  const closeEvent = useCallback(() => setEvDraft(null), []);
  const newEvent = useCallback(() => {
    setEvDraft({ day: 0, start: nextSlot(sRef.current) ?? 540, dur: 60, kind: "meeting", title: "", isNew: true, baseToday: taskCtx.current.today });
  }, []);
  const loadEvents = useCallback(
    (events: CalEvent[]) => {
      if (gate.offerSnapshot() === "discard") return;
      setS((p) => ({ ...p, events }));
    },
    [gate],
  );
  // An open task or event dialog holds refreshes so a snapshot cannot swap the page under it.
  const dialogOpen = !!taskDraft || !!evDraft;
  useEffect(() => {
    gate.hold(dialogOpen);
  }, [gate, dialogOpen]);
  const saveEvent = useCallback(
    (o: EventFields, after?: (id: string) => void) => {
      if (!evDraft || evDraft.readOnly || !taskCtx.current.today) return;
      const draft = evDraft;
      setEvDraft(null);
      toast(draft.isNew ? "Event added" : "Event updated");
      const repeat = o.repeat ?? "none";
      const url = o.url?.trim() || undefined;
      // A series is always saved against the day it was first scheduled, never the occurrence that was clicked.
      // It is measured from the day the draft was opened on, so a rollover while it was open cannot move it.
      const win = eventWindowFor(draft.baseToday ?? taskCtx.current.today, draft.anchor ?? draft.day, o.start, o.dur, taskCtx.current.timeZone);
      const body = {
        title: o.title,
        kind: KIND_UP[o.kind],
        ...win,
        url: url ?? null,
        repeat: repeat.toUpperCase() as "NONE" | "DAILY" | "WEEKDAYS" | "WEEKLY" | "MONTHLY",
        repeatUntil: repeat === "none" ? null : o.until || null,
      };
      const replaceSeries = (id: string, saved: Parameters<typeof toClientEvents>[0]) => {
        const { today, timeZone } = taskCtx.current;
        setS((p) => ({ ...p, events: [...p.events.filter((v) => v.id !== id), ...toClientEvents(saved, today, timeZone)] }));
      };
      if (draft.isNew) {
        const tmp = "tmp-e" + nextId();
        setS((p) => ({ ...p, events: [...p.events, { id: tmp, day: draft.day, anchor: draft.day, title: o.title, start: o.start, dur: o.dur, kind: o.kind, repeat: "none", ...(url ? { url } : {}) }] }));
        let ok = true;
        gate.beginWrite();
        void saveEventAction(body)
          .then((saved) => {
            replaceSeries(tmp, [saved]);
            after?.(saved.id);
          })
          .catch(() => {
            ok = false;
            setS((p) => ({ ...p, events: p.events.filter((v) => v.id !== tmp) }));
            toast("Could not save the event. Try again.");
          })
          .finally(() => gate.endWrite(ok));
        return;
      }
      const before = sRef.current.events.filter((v) => v.id === draft.id);
      setS((p) => ({ ...p, events: p.events.map((v) => (v.id === draft.id ? { ...v, title: o.title, start: o.start, dur: o.dur, kind: o.kind, url } : v)) }));
      if (!draft.id || draft.id.startsWith("tmp-")) return;
      const id = draft.id;
      let ok = true;
      gate.beginWrite();
      void saveEventAction({ id, ...body })
        .then((saved) => {
          replaceSeries(id, [saved]);
          after?.(id); // only once the event itself has saved
        })
        .catch(() => {
          ok = false;
          setS((p) => ({ ...p, events: [...p.events.filter((v) => v.id !== id), ...before] }));
          toast("Could not update the event. Try again.");
        })
        .finally(() => gate.endWrite(ok));
    },
    [evDraft, gate, toast],
  );
  const deleteEvent = useCallback(() => {
    if (!evDraft || evDraft.readOnly) return;
    const draft = evDraft;
    // Deleting any occurrence deletes the whole series.
    const gone = sRef.current.events.filter((v) => v.id === draft.id);
    setS((p) => ({ ...p, events: p.events.filter((v) => v.id !== draft.id) }));
    setEvDraft(null);
    toast(gone.length > 1 ? "Repeating event deleted" : "Event deleted");
    if (!gone.length || !draft.id || draft.id.startsWith("tmp-")) return;
    gate.beginWrite();
    deleteEventAction(draft.id).then(
      () => gate.endWrite(true),
      () => {
        setS((p) => ({ ...p, events: [...p.events, ...gone] }));
        toast("Could not delete the event. Try again.");
        gate.endWrite(false);
      },
    );
  }, [evDraft, gate, toast]);

  /* ----- widgets ----- */
  const reorder = useCallback((from: WidgetKey, to: WidgetKey) => {
    if (from === to) return;
    setS((p) => {
      const o = p.order.filter((k) => k !== from);
      o.splice(o.indexOf(to), 0, from);
      return { ...p, order: o };
    });
  }, []);

  /* ----- palette ----- */
  const [palOpen, setPalOpen] = useState(false);
  const openPal = useCallback(() => setPalOpen(true), []);
  const closePal = useCallback(() => setPalOpen(false), []);
  const palRun = useCallback(
    (it: PalItem | undefined) => {
      if (!it) return;
      setPalOpen(false);
      if (it.k === "add") {
        setTaskDraft({ title: it.title ?? "" });
      } else if (it.k === "nav" && it.v) {
        goView(it.v);
      } else if (it.k === "flow") {
        leaveForView();
        router.push("/flow?start=1");
      } else if (it.k === "theme") {
        setTheme(curTheme() === "dark" ? "light" : "dark");
      }
    },
    [goView, leaveForView, router],
  );

  // Ctrl/Cmd+K toggles the palette from anywhere
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPalOpen((o) => !o);
      }
    };
    document.addEventListener("keydown", h);
    return () => document.removeEventListener("keydown", h);
  }, []);

  const value = useMemo<Ctx>(
    () => ({
      s, hydrated, toast, sideOpen, setSideOpen, goView, leaveForView, goList, setTab,
      addTask, taskDraft, openTaskDialog, openTaskEdit, closeTaskDialog, saveTaskDialog, toggleTask, setTaskStatus, delTask, blockTask, rescheduleTask,
      setWk, evDraft, openEvent, closeEvent, saveEvent, deleteEvent,
      newEvent, reorder, setOrder, loadTasks, loadEvents, requestRefresh, snapshotBusy, palOpen, openPal, closePal, palRun,
    }),
    [s, hydrated, toast, sideOpen, goView, leaveForView, goList, setTab, addTask, taskDraft, openTaskDialog, openTaskEdit, closeTaskDialog, saveTaskDialog, toggleTask, setTaskStatus,
      delTask, blockTask, rescheduleTask, setWk, evDraft,
      openEvent, closeEvent, saveEvent, deleteEvent, newEvent, reorder, setOrder, loadTasks, loadEvents, requestRefresh, snapshotBusy, palOpen, openPal, closePal, palRun],
  );

  const toastState = useMemo(() => ({ msg: toastMsg, show: toastShow }), [toastMsg, toastShow]);
  return (
    <FernCtx.Provider value={value}>
      <ToastCtx.Provider value={toastState}>{children}</ToastCtx.Provider>
    </FernCtx.Provider>
  );
}
