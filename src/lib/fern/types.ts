export type ListName = "Work" | "Personal" | "Health" | "Home";
export type Category = "Housing" | "Food" | "Transport" | "Fun" | "Health" | "Other";
export type EventKind = "meeting" | "focus" | "personal";
export type RepeatKind = "none" | "daily" | "weekdays" | "weekly" | "monthly";
export type ViewKey = "today" | "inbox" | "tasks" | "calendar" | "habits" | "money" | "settings";
export type WidgetKey = "focus" | "schedule" | "inbox" | "reminders" | "habits" | "money";
export type TabKey = "all" | "today" | "upcoming" | "done";

export type TaskStatus = "NOT_STARTED" | "IN_PROGRESS" | "DONE";

export interface Task {
  id: string;
  title: string;
  description?: string;
  due: number | null;
  time: number | null;
  done: boolean;
  status: TaskStatus;
  list: ListName;
  email?: string;
}

export interface EmailAction {
  title: string;
  due: number;
  time?: number;
  list: ListName;
}

export interface Email {
  id: string;
  from: string;
  role: string;
  time: string;
  unread: boolean;
  subj: string;
  body: string;
  act: EmailAction | null;
  added: boolean;
  col: string;
}

export interface CalEvent {
  id: string;
  title: string;
  start: number;
  dur: number;
  day: number;
  kind: EventKind;
  /** Optional meeting link (http or https). */
  url?: string;
  repeat: RepeatKind;
  /** Last day of a repeating series, YYYY-MM-DD, inclusive. */
  until?: string;
  /** Day the series was first scheduled, in days from today. Equals `day` for a single event. */
  anchor: number;
  /** Imported event that can only be edited in its own calendar. */
  readOnly?: boolean;
  /** The outside calendar this event is synced with. */
  source?: "google" | "outlook";
}

export interface Habit {
  n: string;
  d: number[];
}

export interface Tx {
  id: number;
  name: string;
  cat: Category;
  amt: number;
  day: number;
}

export interface Bill {
  id: string;
  name: string;
  cat: Category;
  amt: number;
  due: number;
  paid: boolean;
  task?: number;
}

export interface Sub {
  name: string;
  amt: number;
  renew: number;
}

export interface Money {
  budget: number;
  tx: Tx[];
  bills: Bill[];
  subs: Sub[];
}

export interface FernState {
  list: "all" | ListName;
  tab: TabKey;
  sel: string | undefined;
  order: WidgetKey[];
  wk: number;
  tasks: Task[];
  emails: Email[];
  events: CalEvent[];
  habits: Habit[];
  money: Money;
}

export interface EventDraft {
  day: number;
  start: number;
  dur: number;
  kind: EventKind;
  title: string;
  url?: string;
  repeat?: RepeatKind;
  until?: string;
  /** Day the series was first scheduled (days from today); edits save against this, not the clicked day */
  anchor?: number;
  readOnly?: boolean;
  source?: "google" | "outlook";
  /** id of the event being edited; absent for a new event */
  id?: string;
}
