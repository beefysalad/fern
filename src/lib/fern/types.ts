export type ListName = "Work" | "Personal" | "Health" | "Home";
export type Category = "Housing" | "Food" | "Transport" | "Fun" | "Health" | "Other";
export type EventKind = "meeting" | "focus" | "personal";
export type RepeatKind = "none" | "daily" | "weekdays" | "weekly" | "monthly";
export type ViewKey = "today" | "virtual-home" | "pages" | "briefings" | "vault" | "passwords" | "tasks" | "projects" | "calendar" | "flow" | "habits" | "sleep" | "money" | "settings";
export type WidgetKey = "focus" | "schedule" | "pages" | "reminders" | "habits" | "money";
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
}

export interface CalEvent {
  id: string;
  title: string;
  start: number;
  /** Minutes shown on the day, cut off at midnight. */
  dur: number;
  /** The real length in minutes, only when it is longer than `dur` (the event runs past midnight). Saves use this. */
  fullDur?: number;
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
  /** Came from the outside calendar: link and repeat are changed there, not in Fern. */
  imported?: boolean;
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
  tx: Tx[];
  bills: Bill[];
  subs: Sub[];
}

export interface FernState {
  list: "all" | ListName;
  tab: TabKey;
  order: WidgetKey[];
  wk: number;
  tasks: Task[];
  events: CalEvent[];
  habits: Habit[];
  money: Money;
}

export interface EventDraft {
  day: number;
  start: number;
  dur: number;
  /** See CalEvent.fullDur. */
  fullDur?: number;
  kind: EventKind;
  title: string;
  url?: string;
  repeat?: RepeatKind;
  until?: string;
  /** Day the series was first scheduled (days from today); edits save against this, not the clicked day */
  anchor?: number;
  /** The store's `today` when the draft was opened; its day offsets count from here, so a rollover cannot move the saved day */
  baseToday?: string;
  readOnly?: boolean;
  source?: "google" | "outlook";
  imported?: boolean;
  /** id of the event being edited; absent for a new event */
  id?: string;
}
