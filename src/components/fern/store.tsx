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
import { createTaskAction, deleteTaskAction, setTaskDoneAction, updateTaskDueAction } from "@/app/actions/tasks";
import { createInitialState, DEFAULT_ORDER } from "@/lib/fern/data";
import { addDays, diffDays, utcToZoned, zonedTimeToUtc } from "@/lib/fern/dates";
import type { CalEvent, EventDraft, FernState, ListName, Task, TabKey, ViewKey, WidgetKey } from "@/lib/fern/types";
import { dueLabel, fmt, nextSlot, parse, parseExp, streak, usd } from "@/lib/fern/utils";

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
  k: "add" | "nav" | "theme";
  label: string;
  hint?: string;
  v?: ViewKey;
  p?: { title: string; due: number | null; time: number | null };
}

export function palItems(q: string): PalItem[] {
  const items: PalItem[] = [];
  if (q.trim()) {
    const p = parse(q);
    items.push({
      k: "add",
      label: `Add task: "${p.title}"`,
      hint: [p.due != null ? dueLabel(p.due) : null, p.time != null ? fmt(p.time) : null].filter(Boolean).join(" · ") || "No date",
      p,
    });
  }
  (
    [
      ["Go to Today", "today"],
      ["Go to Inbox", "inbox"],
      ["Go to Tasks", "tasks"],
      ["Go to Calendar", "calendar"],
      ["Go to Habits", "habits"],
      ["Go to Money", "money"],
    ] as [string, ViewKey][]
  ).forEach(([l, v]) => {
    if (!q.trim() || l.toLowerCase().includes(q.toLowerCase())) items.push({ k: "nav", label: l, v });
  });
  if (!q.trim() || "toggle theme dark light".includes(q.toLowerCase())) items.push({ k: "theme", label: "Toggle light and dark theme" });
  return items;
}

interface Ctx {
  s: FernState;
  hydrated: boolean;
  toast: (m: string) => void;
  toastMsg: string;
  toastShow: boolean;
  sideOpen: boolean;
  setSideOpen: (v: boolean) => void;
  // navigation helpers
  goView: (v: ViewKey) => void;
  goList: (l: ListName) => void;
  setTab: (t: TabKey) => void;
  // tasks
  addTask: (o: Partial<Task> & { title: string }) => void;
  addFromInput: (raw: string, kind: "focus" | "big") => void;
  toggleTask: (id: string) => void;
  delTask: (id: string) => void;
  blockTask: (id: string) => void;
  snooze: (id: string) => void;
  /** Loads this account's tasks from the server (replaces whatever is in memory). */
  loadTasks: (tasks: Task[], ctx: TaskContext) => void;
  /** Loads this account's calendar events from the server (replaces whatever is in memory). */
  loadEvents: (events: CalEvent[]) => void;
  // email
  selectMail: (id: string) => void;
  mailAdd: (id: string) => void;
  archive: (id: string) => void;
  // habits / money
  habit: (h: number, i: number) => void;
  addHabit: (name: string) => boolean;
  addExpense: (raw: string) => boolean;
  pay: (bid: string) => void;
  // calendar
  setWk: (d: number) => void;
  evDraft: (EventDraft & { isNew: boolean }) | null;
  openEvent: (d: EventDraft & { isNew: boolean }) => void;
  closeEvent: () => void;
  saveEvent: (o: { title: string; start: number; dur: number; kind: EventDraft["kind"] }) => void;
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
export type TaskContext = { today: string; timeZone: string; listIds: Partial<Record<ListName, string>> };

const FernCtx = createContext<Ctx | null>(null);
export function useFern() {
  const c = useContext(FernCtx);
  if (!c) throw new Error("useFern outside provider");
  return c;
}

export function FernProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const hydrated = useHydrated();
  const [s, setS] = useState<FernState>(createInitialState);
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
  const goView = useCallback(
    (v: ViewKey) => {
      setS((p) => ({ ...p, list: "all", tab: "all" }));
      setSideOpen(false);
      router.push("/" + v);
    },
    [router],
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
  const loadTasks = useCallback((tasks: Task[], ctx: TaskContext) => {
    taskCtx.current = ctx;
    setS((p) => ({ ...p, tasks }));
  }, []);

  const patchTask = useCallback((id: string, patch: Partial<Task>) => {
    setS((p) => ({ ...p, tasks: p.tasks.map((x) => (x.id === id ? { ...x, ...patch } : x)) }));
  }, []);
  const dueDateOf = (due: number | null) => (due == null || !taskCtx.current.today ? undefined : addDays(taskCtx.current.today, due));

  const addTask = useCallback(
    (o: Partial<Task> & { title: string }) => {
      const tmp = "tmp-" + ++uid.current;
      const task: Task = { done: false, time: null, due: null, list: "Personal", ...o, id: tmp };
      setS((p) => ({ ...p, tasks: [task, ...p.tasks] }));
      const due = task.time != null && task.due == null ? 0 : task.due;
      void createTaskAction({
        title: task.title,
        listId: taskCtx.current.listIds[task.list],
        dueDate: dueDateOf(due),
        dueTime: due == null ? undefined : (task.time ?? undefined),
      })
        .then(async (saved) => {
          // Reconcile anything the person did to the task while it was still saving.
          const now = sRef.current.tasks.find((x) => x.id === tmp);
          setS((p) => ({ ...p, tasks: p.tasks.map((x) => (x.id === tmp ? { ...x, id: saved.id } : x)) }));
          if (!now) await deleteTaskAction(saved.id);
          else {
            if (now.done) await setTaskDoneAction(saved.id, true);
            if (now.time !== task.time) await updateTaskDueAction(saved.id, { dueDate: dueDateOf(now.due) ?? null, dueTime: now.time });
          }
        })
        .catch(() => {
          setS((p) => ({ ...p, tasks: p.tasks.filter((x) => x.id !== tmp) }));
          toast("Could not save the task. Try again.");
        });
    },
    [toast],
  );
  const addFromInput = useCallback(
    (raw: string, kind: "focus" | "big") => {
      const p = parse(raw);
      addTask({ title: p.title, due: p.due ?? (kind === "focus" ? 0 : null), time: p.time, list: s.list === "all" ? "Personal" : s.list });
      toast("Task added" + (p.time != null ? " with a reminder at " + fmt(p.time) : ""));
    },
    [addTask, s.list, toast],
  );
  const toggleTask = useCallback(
    (id: string) => {
      const t = s.tasks.find((x) => x.id === id);
      if (!t) return;
      patchTask(id, { done: !t.done });
      if (!t.done) toast("Task completed");
      if (id.startsWith("tmp-")) return; // reconciled when its save finishes
      void setTaskDoneAction(id, !t.done).catch(() => {
        patchTask(id, { done: t.done });
        toast("Could not update the task. Try again.");
      });
    },
    [s.tasks, patchTask, toast],
  );
  const delTask = useCallback(
    (id: string) => {
      const t = s.tasks.find((x) => x.id === id);
      setS((p) => ({ ...p, tasks: p.tasks.filter((x) => x.id !== id) }));
      toast("Task deleted");
      if (!t || id.startsWith("tmp-")) return;
      void deleteTaskAction(id).catch(() => {
        setS((p) => ({ ...p, tasks: [t, ...p.tasks] }));
        toast("Could not delete the task. Try again.");
      });
    },
    [s.tasks, toast],
  );
  const blockTask = useCallback(
    (id: string) => {
      if (!s.tasks.some((x) => x.id === id)) return;
      if (id.startsWith("tmp-")) {
        toast("Still saving this task. Try again in a moment.");
        return;
      }
      void blockTimeForTaskAction(id)
        .then((saved) => {
          const { today, timeZone } = taskCtx.current;
          const start = utcToZoned(new Date(saved.startsAt), timeZone);
          const ev: CalEvent = { id: saved.id, title: saved.title, start: start.minutes, dur: 30, day: diffDays(start.ymd, today), kind: "focus" };
          setS((p) => ({ ...p, events: [...p.events, ev] }));
          toast("Blocked " + fmt(start.minutes) + " for this task");
        })
        .catch((e: unknown) => {
          toast(e instanceof Error && /slot/i.test(e.message) ? "No free 30 minute slot left today" : "Could not block time. Try again.");
        });
    },
    [s.tasks, toast],
  );
  const snooze = useCallback(
    (id: string) => {
      const t = s.tasks.find((x) => x.id === id);
      if (!t || t.time == null) return;
      const nt = Math.min(t.time + 60, 1380);
      patchTask(id, { time: nt });
      toast("Snoozed to " + fmt(nt));
      if (id.startsWith("tmp-")) return;
      void updateTaskDueAction(id, { dueDate: dueDateOf(t.due ?? 0) ?? null, dueTime: nt }).catch(() => {
        patchTask(id, { time: t.time });
        toast("Could not snooze the task. Try again.");
      });
    },
    [s.tasks, patchTask, toast],
  );

  /* ----- email ----- */
  const selectMail = useCallback(
    (id: string) => setS((p) => ({ ...p, sel: id, emails: p.emails.map((m) => (m.id === id ? { ...m, unread: false } : m)) })),
    [],
  );
  const mailAdd = useCallback(
    (id: string) => {
      const m = s.emails.find((x) => x.id === id);
      if (!m || !m.act || m.added) return;
      const act = m.act;
      setS((p) => ({ ...p, emails: p.emails.map((x) => (x.id === id ? { ...x, added: true } : x)) }));
      addTask({ title: act.title, due: act.due, time: act.time ?? null, list: act.list, email: m.id });
      toast("Added to your tasks");
    },
    [s.emails, addTask, toast],
  );
  const archive = useCallback(
    (id: string) => {
      setS((p) => {
        const emails = p.emails.filter((x) => x.id !== id);
        return { ...p, emails, sel: emails[0]?.id };
      });
      toast("Archived");
    },
    [toast],
  );

  /* ----- habits / money ----- */
  const habit = useCallback(
    (h: number, i: number) => {
      const cur = s.habits[h];
      const turningOn = !cur.d[i];
      const nd = cur.d.map((v, k) => (k === i ? (v ? 0 : 1) : v));
      setS((p) => ({ ...p, habits: p.habits.map((x, k) => (k === h ? { ...x, d: nd } : x)) }));
      if (i === nd.length - 1 && turningOn) toast(streak(nd) + " day streak. Nice.");
    },
    [s.habits, toast],
  );
  const addHabit = useCallback(
    (name: string) => {
      if (!name.trim()) return false;
      setS((p) => ({ ...p, habits: [...p.habits, { n: name.trim(), d: Array(84).fill(0) }] }));
      toast("Habit added");
      return true;
    },
    [toast],
  );
  const addExpense = useCallback(
    (raw: string) => {
      if (!raw.trim()) return false;
      const p = parseExp(raw);
      if (!p) {
        toast('Add an amount, for example "coffee 4.50"');
        return false;
      }
      const id = ++uid.current;
      setS((st) => ({ ...st, money: { ...st.money, tx: [{ id, ...p, day: 0 }, ...st.money.tx] } }));
      toast("Added " + usd(p.amt) + " to " + p.cat);
      return true;
    },
    [toast],
  );
  const pay = useCallback(
    (bid: string) => {
      const b = s.money.bills.find((x) => x.id === bid);
      if (!b || b.paid) return;
      const id = ++uid.current;
      setS((p) => ({
        ...p,
        money: {
          ...p.money,
          bills: p.money.bills.map((x) => (x.id === bid ? { ...x, paid: true } : x)),
          tx: [{ id, name: b.name + " bill", cat: b.cat, amt: b.amt, day: 0 }, ...p.money.tx],
        },
        tasks: p.tasks.map((x) => (String(x.id) === String(b.task) ? { ...x, done: true } : x)),
      }));
      toast("Marked " + b.name + " as paid");
    },
    [s.money.bills, toast],
  );

  /* ----- calendar ----- */
  const setWk = useCallback((d: number) => setS((p) => ({ ...p, wk: d === 0 ? 0 : p.wk + d })), []);
  const [evDraft, setEvDraft] = useState<(EventDraft & { isNew: boolean }) | null>(null);
  const openEvent = useCallback((d: EventDraft & { isNew: boolean }) => setEvDraft(d), []);
  const closeEvent = useCallback(() => setEvDraft(null), []);
  const newEvent = useCallback(() => {
    setEvDraft({ day: 0, start: nextSlot(s) ?? 540, dur: 60, kind: "meeting", title: "", isNew: true });
  }, [s]);
  const loadEvents = useCallback((events: CalEvent[]) => setS((p) => ({ ...p, events })), []);
  const KIND_UP = { meeting: "MEETING", focus: "FOCUS", personal: "PERSONAL" } as const;
  /** The saved start and end instants for an event shown on `day` (days from today) at `start` minutes. */
  const eventWindow = (day: number, start: number, dur: number) => {
    const { today, timeZone } = taskCtx.current;
    const ymd = addDays(today, day);
    return { startsAt: zonedTimeToUtc(ymd, start, timeZone).toISOString(), endsAt: zonedTimeToUtc(ymd, start + dur, timeZone).toISOString() };
  };
  const saveEvent = useCallback(
    (o: { title: string; start: number; dur: number; kind: EventDraft["kind"] }) => {
      if (!evDraft || !taskCtx.current.today) return;
      const draft = evDraft;
      setEvDraft(null);
      toast(draft.isNew ? "Event added" : "Event updated");
      const win = eventWindow(draft.day, o.start, o.dur);
      const body = { title: o.title, kind: KIND_UP[o.kind], ...win };
      if (draft.isNew) {
        const tmp = "tmp-e" + nextId();
        setS((p) => ({ ...p, events: [...p.events, { id: tmp, day: draft.day, ...o }] }));
        void saveEventAction(body)
          .then((saved) => setS((p) => ({ ...p, events: p.events.map((v) => (v.id === tmp ? { ...v, id: saved.id } : v)) })))
          .catch(() => {
            setS((p) => ({ ...p, events: p.events.filter((v) => v.id !== tmp) }));
            toast("Could not save the event. Try again.");
          });
        return;
      }
      const before = s.events.find((v) => v.id === draft.id);
      setS((p) => ({ ...p, events: p.events.map((v) => (v.id === draft.id ? { ...v, ...o } : v)) }));
      if (!draft.id || draft.id.startsWith("tmp-")) return;
      void saveEventAction({ id: draft.id, ...body }).catch(() => {
        if (before) setS((p) => ({ ...p, events: p.events.map((v) => (v.id === before.id ? before : v)) }));
        toast("Could not update the event. Try again.");
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- eventWindow only reads a ref
    [evDraft, s.events, toast],
  );
  const deleteEvent = useCallback(() => {
    if (!evDraft) return;
    const draft = evDraft;
    const gone = s.events.find((v) => v.id === draft.id);
    setS((p) => ({ ...p, events: p.events.filter((v) => v.id !== draft.id) }));
    setEvDraft(null);
    toast("Event deleted");
    if (!gone || !draft.id || draft.id.startsWith("tmp-")) return;
    void deleteEventAction(draft.id).catch(() => {
      setS((p) => ({ ...p, events: [...p.events, gone] }));
      toast("Could not delete the event. Try again.");
    });
  }, [evDraft, s.events, toast]);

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
      if (it.k === "add" && it.p) {
        addTask({ title: it.p.title, due: it.p.due, time: it.p.time, list: "Personal" });
        toast("Task added" + (it.p.time != null ? " with a reminder at " + fmt(it.p.time) : ""));
      } else if (it.k === "nav" && it.v) {
        goView(it.v);
      } else if (it.k === "theme") {
        setTheme(curTheme() === "dark" ? "light" : "dark");
      }
    },
    [addTask, goView, toast],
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
      s, hydrated, toast, toastMsg, toastShow, sideOpen, setSideOpen, goView, goList, setTab,
      addTask, addFromInput, toggleTask, delTask, blockTask, snooze, selectMail, mailAdd, archive,
      habit, addHabit, addExpense, pay, setWk, evDraft, openEvent, closeEvent, saveEvent, deleteEvent,
      newEvent, reorder, setOrder, loadTasks, loadEvents, palOpen, openPal, closePal, palRun,
    }),
    [s, hydrated, toast, toastMsg, toastShow, sideOpen, goView, goList, setTab, addTask, addFromInput, toggleTask,
      delTask, blockTask, snooze, selectMail, mailAdd, archive, habit, addHabit, addExpense, pay, setWk, evDraft,
      openEvent, closeEvent, saveEvent, deleteEvent, newEvent, reorder, setOrder, loadTasks, loadEvents, palOpen, openPal, closePal, palRun],
  );

  return <FernCtx.Provider value={value}>{children}</FernCtx.Provider>;
}
