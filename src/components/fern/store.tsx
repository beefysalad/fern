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
import { baseDayOf, eventWindowFor, reinsertAt, savedDuration } from "@/lib/fern/task-reconcile";
import { createInitialState, DEFAULT_ORDER } from "@/lib/fern/data";
import { addDays, diffDays, utcToZoned } from "@/lib/fern/dates";
import { COMPUTER_ONLY } from "@/lib/fern/sidebar";
import type { CalEvent, EventDraft, FernState, ListName, RepeatKind, Task, TaskStatus, TabKey, ViewKey, WidgetKey } from "@/lib/fern/types";
import { fmt, nextSlot } from "@/lib/fern/utils";
import { DEFAULT_EVENT_MINUTES, parseQuickAdd, quickDay, quickTimes, type QuickAdd, type QuickNow } from "@/lib/fern/quick-add";
import { startCreate, type PendingCreate } from "@/lib/fern/pending-create";
import { toClientEvents } from "@/lib/fern/event-view";
import { parseQuickTicket, type QuickTicket } from "@/lib/fern/quick-ticket";
import { parseRef, refOf, TYPES, type TicketCard, type TicketRef } from "@/lib/fern/tickets";

/** false during SSR/hydration, true afterwards. Gates anything that reads the clock. */
export function useHydrated() {
  return useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
}

import { curTheme, setTheme } from "./theme-dom";
export { curTheme, setTheme, originOf } from "./theme-dom";

export interface PalItem {
  /** "task", "event" and "ticket" save at once; "form" opens the full dialog, filled in. */
  k: "task" | "event" | "form" | "nav" | "theme" | "flow" | "ticket" | "open";
  label: string;
  hint?: string;
  v?: ViewKey;
  /** For "task", "event" and "form": what the typed line means. */
  quick?: QuickAdd;
  /** For "ticket": what will be saved. */
  ticket?: QuickTicket;
  /** For "open": the project or ticket page. */
  href?: string;
  /** For "form": which dialog to open. */
  as?: "task" | "event";
  /** The line under the label. `got` marks what was read from the typed text, not filled in. */
  facts?: { text: string; got: boolean }[];
}

/** The rows for a typed line. An event needs a time, so it is only offered with one; a length or an end puts it first. */
function quickItems(text: string, now: QuickNow, list: ListName): PalItem[] {
  const quick = parseQuickAdd(text, now);
  const { title, date, time, dur } = quick;
  const day = { text: date ? quickDay(date, now.ymd) : "No date", got: date !== null };
  const task: PalItem = {
    k: "task", label: title, hint: "Task", quick: { ...quick, list: quick.list ?? list },
    facts: [day, ...(time !== null ? [{ text: fmt(time), got: true }] : []), { text: quick.list ?? list, got: quick.list !== null }],
  };
  const rows = [task];
  if (time !== null) {
    const event: PalItem = { k: "event", label: title, hint: "Event", quick, facts: [day, { text: quickTimes(time, dur ?? DEFAULT_EVENT_MINUTES), got: true }] };
    if (dur !== null) rows.unshift(event);
    else rows.push(event);
  }
  return [...rows, { k: "form", as: rows[0].k === "event" ? "event" : "task", label: "Open the full form", quick: task.quick }];
}

/** Active projects only, and the tickets a search of `q` found. */
type PalExtra = { projects: { key: string; id: string; name: string }[]; found: TicketCard[]; phone?: boolean };

/** The project and ticket rows: those that lead the list, and those that follow everything else. */
function projectItems(q: string, { projects, found }: PalExtra): { first: PalItem[]; last: PalItem[] } {
  const typed = q.trim().toLowerCase();
  const first: PalItem[] = [];
  const last: PalItem[] = projects
    .filter((p) => p.name.toLowerCase().includes(typed) || p.key.toLowerCase().startsWith(typed))
    .map((p) => ({ k: "open", label: `Open ${p.name}`, hint: "Project", href: `/projects/${p.key}` }));
  const row = (t: TicketRef, title?: string): PalItem => ({
    k: "open", label: `Open ${refOf(t)}`, hint: "Ticket", href: `/projects/${t.key}/${t.number}`,
    ...(title === undefined ? {} : { facts: [{ text: title, got: false }] }),
  });
  const active = (key: string) => projects.some((p) => p.key === key);
  // A line that is just an id opens it at once, without waiting for the search, which only adds the title.
  const id = parseRef(q);
  const isId = (t: TicketRef) => t.key === id?.key && t.number === id.number;
  if (id && active(id.key)) first.push(row(id, found.find(isId)?.title));
  // The search also finds tickets of parked projects, which are left out here.
  for (const t of found) if (active(t.key) && !isId(t)) last.push(row(t, t.title));
  const ticket = parseQuickTicket(q, projects);
  if (ticket) {
    const facts = [{ text: TYPES.find((t) => t.value === ticket.type)!.label, got: true }, { text: ticket.title, got: false }];
    first.push({ k: "ticket", label: `Add ticket to ${ticket.projectName}`, ticket, facts });
  }
  return { first, last };
}

/** `now` is null until the account's day is known; until then there is nothing to measure a date from. */
export function palItems(q: string, now: QuickNow | null = null, list: ListName = "Personal", extra: PalExtra = { projects: [], found: [] }): PalItem[] {
  const items: PalItem[] = [];
  const typed = q.trim().toLowerCase();
  (
    [
      ["Go to Today", "today"],
      ["Go to Virtual Home", "virtual-home"],
      ["Go to Pages", "pages"],
      ["Go to Briefings", "briefings"],
      ["Open Vault", "vault"],
      ["Open Passwords", "passwords"],
      ["Go to Tasks", "tasks"],
      ["Go to Projects", "projects"],
      ["Go to Calendar", "calendar"],
      ["Go to Flow", "flow"],
      ["Go to Habits", "habits"],
      ["Go to Sleep", "sleep"],
      ["Go to Money", "money"],
    ] as [string, ViewKey][]
  ).forEach(([l, v]) => {
    if (extra.phone && (COMPUTER_ONLY as readonly string[]).includes(v)) return;
    if (l.toLowerCase().includes(typed)) items.push({ k: "nav", label: l, v });
  });
  if ("start a flow session focus timer pomodoro".includes(typed)) items.push({ k: "flow", label: "Start a Flow session" });
  if ("toggle theme dark light / toggle light and dark theme".includes(typed)) items.push({ k: "theme", label: "Toggle light and dark theme" });
  if (!typed) return items;
  const { first, last } = projectItems(q, extra);
  if (!now) return [...first, ...items, ...last];
  // Enter saves at once, so typing the name of a page or command has to lead there, not to a task called "calendar".
  const names = (it: PalItem) => (it.k === "nav" ? [it.v!.replace("-", " ")] : it.k === "flow" ? ["flow", "timer", "pomodoro"] : ["theme", "dark", "light", "toggle theme"]);
  // Short beginnings only count for the name itself: "go to" is also how a task starts, "go to cal" is not.
  const named = (it: PalItem) => (typed.length > 1 && names(it).some((w) => w.startsWith(typed))) || (typed.length > 6 && it.label.toLowerCase().startsWith(typed));
  return [...first, ...items.filter(named), ...quickItems(q.trim(), now, list), ...items.filter((it) => !named(it)), ...last];
}

const UNDO_MS = 6000;
type AfterTask = (id: string, quick: QuickAdd) => Promise<boolean>;

interface Ctx {
  s: FernState;
  hydrated: boolean;
  /** With `undo`, the message stays longer and carries an Undo button. */
  toast: (m: string, undo?: () => void, ms?: number) => void;
  sideOpen: boolean;
  setSideOpen: (v: boolean) => void;
  // navigation helpers
  goView: (v: ViewKey) => void;
  /** For a `<Link>` to a view: what goView does besides navigating, since the link itself navigates. */
  leaveForView: () => void;
  /** Which list the Tasks page shows. */
  setList: (l: ListName | "all") => void;
  setTab: (t: TabKey) => void;
  // tasks
  /** `after` runs once the task has a saved id, for things that attach to it (such as reminders). `onFail` runs if there is no task in the end (the save failed, or it was removed while saving). If such a removal fails the task is still there, and `after` runs. */
  addTask: (o: Partial<Task> & { title: string }, after?: (id: string) => void, onFail?: () => void) => PendingCreate;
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
  /** Loads one server snapshot (tasks, events and context) as a whole, or not at all if a write makes it stale. */
  loadSnapshot: (snap: { tasks: Task[]; events: CalEvent[]; ctx: TaskContext }) => void;
  /** Asks for a fresh server snapshot; it runs now if no task or event write is pending, else once they settle. */
  requestRefresh: () => void;
  /** Asks again if the last refresh never produced a payload (Next drops a refresh when a navigation starts). */
  retryRefresh: () => void;
  /** The account day of the snapshot that was last applied ("" before the first). */
  appliedToday: string;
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
  /** `afterTask` runs once a task added here has a saved id; it answers false if it could not set the reminder. */
  palRun: (it: PalItem | undefined, afterTask?: AfterTask) => void;
  /** The day and minute it is now in the account's time zone; null before the account has loaded. */
  zonedNow: () => QuickNow | null;
}

/** What the client needs to turn a "due in N days" offset and a list name into server ids and dates. */
/** What the task dialog starts with. With an id it edits that task; without one it makes a new task. */
export type TaskDraft = { id?: string; title: string; description?: string; date?: string | null; time?: number | null; list?: ListName; status?: TaskStatus };
export type TaskContext = { today: string; timeZone: string; listIds: Partial<Record<ListName, string>> };

const FernCtx = createContext<Ctx | null>(null);
/** The toast on screen. Kept apart from FernCtx so showing or hiding a toast re-renders only the toast itself. */
const ToastCtx = createContext<{ msg: string; show: boolean; undo?: () => void }>({ msg: "", show: false });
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

/** What the server is sent for an event that runs over `win`. */
const eventBody = (o: EventFields, win: { startsAt: string; endsAt: string }) => {
  const repeat = o.repeat ?? "none";
  return {
    title: o.title,
    kind: KIND_UP[o.kind],
    ...win,
    url: o.url?.trim() || null,
    repeat: repeat.toUpperCase() as "NONE" | "DAILY" | "WEEKDAYS" | "WEEKLY" | "MONTHLY",
    repeatUntil: repeat === "none" ? null : o.until || null,
  };
};

export function FernProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const hydrated = useHydrated();
  const [gate] = useState(() => createSnapshotGate(() => router.refresh()));
  const requestRefresh = useCallback(() => gate.requestRefresh(), [gate]);
  useEffect(() => {
    gate.activate();
    return () => gate.dispose();
  }, [gate]);
  const retryRefresh = useCallback(() => gate.retryIfAwaiting(), [gate]);
  const [appliedToday, setAppliedToday] = useState("");
  const [ledger] = useState(() => createLedger<TaskFields>());
  const [s, setS] = useState<FernState>(() => ({ ...createInitialState(), habits: [], money: { tx: [], bills: [], subs: [] } }));
  const uid = useRef(100);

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
  const [toastUndo, setToastUndo] = useState<(() => void) | undefined>(undefined);
  const liveUndo = useRef<{ undo: () => void; until: number; of?: PendingCreate } | null>(null);
  const toast = useCallback((m: string, undo?: () => void, ms = undo ? UNDO_MS : 2200) => {
    liveUndo.current = undo ? { undo, until: Date.now() + ms } : null;
    setToastMsg(m);
    setToastUndo(() => undo);
    setToastShow(true);
    clearTimeout(tt.current);
    tt.current = setTimeout(() => setToastShow(false), ms);
  }, []);
  /** For trouble with an item added earlier: says so at once, unless a newer item's Undo is on screen. Then it waits its turn. */
  const report = useCallback(
    (m: string, of: PendingCreate) => {
      const say = () => {
        const live = liveUndo.current;
        const left = live && live.of !== of ? live.until - Date.now() : 0;
        if (left > 0) setTimeout(say, left + 50);
        else toast(m);
      };
      say();
    },
    [toast],
  );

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
  const setList = useCallback((l: ListName | "all") => setS((p) => ({ ...p, list: l })), []);
  const setTab = useCallback((t: TabKey) => setS((p) => ({ ...p, tab: t })), []);

  /* ----- tasks (saved to the account; the UI updates first, then reconciles) ----- */
  const taskCtx = useRef<TaskContext>({ today: "", timeZone: "UTC", listIds: {} });
  const sRef = useRef(s);
  useEffect(() => {
    sRef.current = s;
  }, [s]);
  const loadSnapshot = useCallback(
    (snap: { tasks: Task[]; events: CalEvent[]; ctx: TaskContext }) => {
      // A write was pending or started after this snapshot was asked for, or a dialog is open: it may undo that write
      // or swap the page under the dialog, so a fresh one is requested instead. Tasks, events and context go together.
      if (gate.offerSnapshot(snap.tasks) === "discard") return;
      taskCtx.current = snap.ctx;
      setAppliedToday(snap.ctx.today);
      setS((p) => ({ ...p, tasks: snap.tasks, events: snap.events }));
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

  /** New tasks by the id they have on screen until they are saved, so removing one early also removes its saved copy. */
  const newTasks = useRef(new Map<string, PendingCreate>());
  const addTask = useCallback(
    (o: Partial<Task> & { title: string }, after?: (id: string) => void, onFail?: () => void) => {
      const tmp = "tmp-" + ++uid.current;
      let id = tmp;
      const drop = () => setS((p) => ({ ...p, tasks: p.tasks.filter((x) => x.id !== tmp && x.id !== id) }));
      const task: Task = { done: false, status: "NOT_STARTED", time: null, due: null, list: "Personal", ...o, id: tmp };
      setS((p) => ({ ...p, tasks: [task, ...p.tasks] }));
      const due = dueOffset(task);
      const pending = startCreate({
        save: () =>
          createTaskAction({
            title: task.title,
            description: task.description,
            listId: taskCtx.current.listIds[task.list],
            dueDate: dueDateOf(due),
            dueTime: due == null ? undefined : (task.time ?? undefined),
            status: task.status,
          }),
        remove: deleteTaskAction,
        onSaved: async (saved) => {
          // Reconcile anything the person did to the task while it was still saving.
          const now = sRef.current.tasks.find((x) => x.id === tmp) ?? task;
          id = saved.id;
          setS((p) => ({ ...p, tasks: p.tasks.map((x) => (x.id === tmp ? { ...x, id: saved.id } : x)) }));
          after?.(saved.id);
          if (now.status !== task.status) await setTaskStatusAction(saved.id, now.status);
          // A reschedule changes the day and an edit can change the time: either one was never sent.
          const nowDue = dueOffset(now);
          if (nowDue !== due || now.time !== task.time) await updateTaskDueAction(saved.id, { dueDate: dueDateOf(nowDue) ?? null, dueTime: nowDue == null ? null : now.time });
        },
        onSaveFailed: () => {
          const created = id !== tmp;
          if (!created) drop(); // a task that was created stays; the refresh after a failed write shows what was saved
          report("Could not save the task. Try again.", handle);
          if (!created) onFail?.();
        },
        onRemoved: () => {
          if (id === tmp) onFail?.();
        },
        onRemoveFailed: (saved) => {
          report("Could not delete the task. Try again.", handle); // the refresh brings it back
          // It exists after all. Saying it was never made would let a briefing item be added twice.
          if (id === tmp) after?.(saved);
        },
        begin: gate.beginWrite,
        end: (ok) => {
          gate.endWrite(ok);
          setTimeout(() => newTasks.current.delete(tmp), 1000); // a click made just before the redraw still carries this id
        },
      });
      const handle = { cancelled: pending.cancelled, cancel: () => (drop(), pending.cancel()) };
      newTasks.current.set(tmp, handle);
      return handle;
    },
    [gate, report],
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
      if (id.startsWith("tmp-")) newTasks.current.get(id)?.cancel();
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
      setEvDraft({ ...d, baseToday: baseDayOf(d.baseToday, taskCtx.current.today) });
    },
    [toast],
  );
  const closeEvent = useCallback(() => setEvDraft(null), []);
  const newEvent = useCallback(() => {
    setEvDraft({ day: 0, start: nextSlot(sRef.current) ?? 540, dur: 60, kind: "meeting", title: "", isNew: true, baseToday: taskCtx.current.today });
  }, []);
  // An open task or event dialog holds refreshes so a snapshot cannot swap the page under it.
  const dialogOpen = !!taskDraft || !!evDraft;
  useEffect(() => {
    gate.hold(dialogOpen);
  }, [gate, dialogOpen]);
  /** Swaps every occurrence of `id` on screen for what the server saved. */
  const replaceSeries = useCallback((id: string, saved: Parameters<typeof toClientEvents>[0]) => {
    const { today, timeZone } = taskCtx.current;
    setS((p) => ({ ...p, events: [...p.events.filter((v) => v.id !== id), ...toClientEvents(saved, today, timeZone)] }));
  }, []);
  /** New events by the id they have on screen until they are saved; see `newTasks`. */
  const newEvents = useRef(new Map<string, PendingCreate>());
  /** Shows a new event now and saves it. */
  const createEvent = useCallback(
    (o: EventFields, day: number, win: { startsAt: string; endsAt: string }, after?: (id: string) => void): PendingCreate => {
      const tmp = "tmp-e" + ++uid.current;
      let id = tmp;
      const drop = () => setS((p) => ({ ...p, events: p.events.filter((v) => v.id !== tmp && v.id !== id) }));
      const url = o.url?.trim() || undefined;
      setS((p) => ({ ...p, events: [...p.events, { id: tmp, day, anchor: day, title: o.title, start: o.start, dur: o.dur, kind: o.kind, repeat: "none", ...(url ? { url } : {}) }] }));
      const pending = startCreate({
        save: () => saveEventAction(eventBody(o, win)),
        remove: deleteEventAction,
        onSaved: (saved) => {
          id = saved.id;
          replaceSeries(tmp, [saved]);
          after?.(saved.id);
        },
        onSaveFailed: () => {
          drop();
          report("Could not save the event. Try again.", handle);
        },
        onRemoveFailed: () => report("Could not delete the event. Try again.", handle), // the refresh brings it back
        begin: gate.beginWrite,
        end: (ok) => {
          gate.endWrite(ok);
          setTimeout(() => newEvents.current.delete(tmp), 1000); // a click made just before the redraw still carries this id
        },
      });
      const handle = { cancelled: pending.cancelled, cancel: () => (drop(), pending.cancel()) };
      newEvents.current.set(tmp, handle);
      return handle;
    },
    [gate, replaceSeries, report],
  );
  const removeEvent = useCallback(
    (id: string) => {
      // Deleting any occurrence deletes the whole series.
      const gone = sRef.current.events.filter((v) => v.id === id);
      setS((p) => ({ ...p, events: p.events.filter((v) => v.id !== id) }));
      toast(gone.length > 1 ? "Repeating event deleted" : "Event deleted");
      if (id.startsWith("tmp-")) newEvents.current.get(id)?.cancel();
      if (!gone.length || id.startsWith("tmp-")) return;
      gate.beginWrite();
      deleteEventAction(id).then(
        () => gate.endWrite(true),
        () => {
          setS((p) => ({ ...p, events: [...p.events, ...gone] }));
          toast("Could not delete the event. Try again.");
          gate.endWrite(false);
        },
      );
    },
    [gate, toast],
  );
  const saveEvent = useCallback(
    (o: EventFields, after?: (id: string) => void) => {
      if (!evDraft || evDraft.readOnly || !baseDayOf(evDraft.baseToday, taskCtx.current.today)) return;
      const draft = evDraft;
      setEvDraft(null);
      toast(draft.isNew ? "Event added" : "Event updated");
      const url = o.url?.trim() || undefined;
      // A series is always saved against the day it was first scheduled, never the occurrence that was clicked.
      // It is measured from the day the draft was opened on, so a rollover while it was open cannot move it.
      const win = eventWindowFor(baseDayOf(draft.baseToday, taskCtx.current.today), draft.anchor ?? draft.day, o.start, savedDuration(draft, o.dur), taskCtx.current.timeZone);
      const body = eventBody(o, win);
      if (draft.isNew) {
        createEvent(o, draft.day, win, after);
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
    [createEvent, evDraft, gate, replaceSeries, toast],
  );
  const deleteEvent = useCallback(() => {
    if (!evDraft || evDraft.readOnly) return;
    setEvDraft(null);
    if (evDraft.id) removeEvent(evDraft.id);
  }, [evDraft, removeEvent]);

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
  const zonedNow = useCallback((): QuickNow | null => (taskCtx.current.today ? utcToZoned(new Date(), taskCtx.current.timeZone) : null), []);
  /** Saves a typed line as it was previewed, with a way back. */
  const quickSave = useCallback(
    (k: "task" | "event", q: QuickAdd, afterTask?: AfterTask) => {
      const { today, timeZone } = taskCtx.current;
      const day = q.date ? diffDays(q.date, today) : null;
      if (k === "event" && day !== null && q.time !== null) {
        const dur = q.dur ?? DEFAULT_EVENT_MINUTES;
        const added = createEvent({ title: q.title, start: q.time, dur, kind: "meeting" }, day, eventWindowFor(today, day, q.time, dur, timeZone));
        toast("Event added", () => {
          toast("Event deleted");
          added.cancel();
        });
        if (liveUndo.current) liveUndo.current.of = added;
        return;
      }
      const undo = () => {
        toast("Task deleted");
        added.cancel();
      };
      /** Says the reminder failed without taking away a newer Undo, or bringing this one back once its time is up. */
      const tell = () => {
        if (added.cancelled()) return;
        const live = liveUndo.current;
        const left = live ? live.until - Date.now() : 0;
        if (live?.undo === undo && left > 2000) {
          toast("Task added, but its reminder could not be set. Open the task to try again.", undo, left);
          if (liveUndo.current) liveUndo.current.of = added;
        } else if (left > 0) setTimeout(tell, left + 50);
        else toast(`The reminder for "${q.title}" could not be set. Open the task to try again.`, undefined, 4000);
      };
      const added = addTask({ title: q.title, due: day, time: q.time, list: q.list ?? "Personal" }, (id) => {
        if (added.cancelled()) return;
        void afterTask?.(id, q).then((ok) => {
          if (!ok) tell();
        });
      });
      toast("Task added", undo);
      if (liveUndo.current) liveUndo.current.of = added;
    },
    [addTask, createEvent, toast],
  );
  const palRun = useCallback(
    (it: PalItem | undefined, afterTask?: AfterTask) => {
      if (!it) return;
      setPalOpen(false);
      const q = it.quick;
      if (q && (it.k === "task" || it.k === "event")) {
        quickSave(it.k, q, afterTask);
      } else if (q && it.as === "event" && q.date && q.time !== null) {
        const { today } = taskCtx.current;
        setEvDraft({ day: diffDays(q.date, today), start: q.time, dur: q.dur ?? DEFAULT_EVENT_MINUTES, kind: "meeting", title: q.title, isNew: true, baseToday: today });
      } else if (q) {
        setTaskDraft({ title: q.title, date: q.date, time: q.time, list: q.list ?? undefined });
      } else if (it.href) {
        leaveForView();
        router.push(it.href);
      } else if (it.k === "nav" && it.v) {
        goView(it.v);
      } else if (it.k === "flow") {
        leaveForView();
        router.push("/flow?start=1");
      } else if (it.k === "theme") {
        setTheme(curTheme() === "dark" ? "light" : "dark");
      }
    },
    [goView, leaveForView, quickSave, router],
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
      s, hydrated, toast, sideOpen, setSideOpen, goView, leaveForView, setList, setTab,
      addTask, taskDraft, openTaskDialog, openTaskEdit, closeTaskDialog, saveTaskDialog, toggleTask, setTaskStatus, delTask, blockTask, rescheduleTask,
      setWk, evDraft, openEvent, closeEvent, saveEvent, deleteEvent,
      newEvent, reorder, setOrder, loadSnapshot, requestRefresh, retryRefresh, appliedToday, palOpen, openPal, closePal, palRun, zonedNow,
    }),
    [s, hydrated, toast, sideOpen, goView, leaveForView, setList, setTab, addTask, taskDraft, openTaskDialog, openTaskEdit, closeTaskDialog, saveTaskDialog, toggleTask, setTaskStatus,
      delTask, blockTask, rescheduleTask, setWk, evDraft,
      openEvent, closeEvent, saveEvent, deleteEvent, newEvent, reorder, setOrder, loadSnapshot, requestRefresh, retryRefresh, appliedToday, palOpen, openPal, closePal, palRun, zonedNow],
  );

  const toastState = useMemo(() => ({ msg: toastMsg, show: toastShow, undo: toastUndo }), [toastMsg, toastShow, toastUndo]);
  return (
    <FernCtx.Provider value={value}>
      <ToastCtx.Provider value={toastState}>{children}</ToastCtx.Provider>
    </FernCtx.Provider>
  );
}
