import type { Bill, Category, FernState, Habit, Task } from "./types";

export const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export const FULL = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

export const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

export const dateOf = (o: number) => {
  const d = new Date();
  d.setDate(d.getDate() + o);
  return d;
};

export function dueLabel(o: number | null): string {
  if (o == null) return "No date";
  if (o < 0) return "Overdue";
  if (o === 0) return "Today";
  if (o === 1) return "Tomorrow";
  const d = dateOf(o);
  return o < 7 ? DAYS[d.getDay()] : d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

export const fmt = (m: number) => {
  const h = Math.floor(m / 60);
  const mm = m % 60;
  return `${h % 12 || 12}:${String(mm).padStart(2, "0")} ${h < 12 || h === 24 ? "AM" : "PM"}`;
};

export const nowMin = () => {
  const d = new Date();
  return d.getHours() * 60 + d.getMinutes();
};

/** Natural-language capture: pulls a due offset and time of day out of free text. */
export function parse(raw: string): { title: string; due: number | null; time: number | null } {
  let t = " " + raw.trim() + " ";
  let due: number | null = null;
  let time: number | null = null;
  let m = t.match(/\s(\d{1,2})(?::(\d{2}))?\s?(am|pm)\b/i);
  if (m) {
    let h = +m[1] % 12;
    if (/pm/i.test(m[3])) h += 12;
    time = h * 60 + (+m[2] || 0);
    t = t.replace(m[0], " ");
  }
  m = t.match(/\b(today|tonight|tomorrow|tmrw|monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tues?|wed|thu(?:rs?)?|fri|sat|sun)\b/i);
  if (m) {
    const w = m[1].toLowerCase();
    if (w === "today" || w === "tonight") due = 0;
    else if (w === "tomorrow" || w === "tmrw") due = 1;
    else {
      const idx = FULL.findIndex((f) => f.startsWith(w.slice(0, 3)));
      due = (idx - new Date().getDay() + 7) % 7 || 7;
    }
    t = t.replace(m[0], " ");
  }
  if (time != null && due == null) due = 0;
  let title = t.replace(/\s+(on|at|by|for|this)\s*$/i, "").replace(/\s{2,}/g, " ").trim() || raw.trim();
  title = title.charAt(0).toUpperCase() + title.slice(1);
  return { title, due, time };
}

export function parseExp(raw: string): { name: string; amt: number; cat: Category } | null {
  const m = raw.match(/[$₱]?(\d+(?:\.\d{1,2})?)\s*$/) || raw.match(/[$₱]?(\d+(?:\.\d{1,2})?)/);
  if (!m) return null;
  const amt = parseFloat(m[1]);
  let name = raw.replace(m[0], " ").replace(/\s{2,}/g, " ").trim() || "Expense";
  name = name.charAt(0).toUpperCase() + name.slice(1);
  const k = name.toLowerCase();
  const cat: Category = /coffee|lunch|dinner|grocer|pizza|food|snack|restaurant/.test(k)
    ? "Food"
    : /uber|taxi|gas|fuel|metro|bus|train|parking/.test(k)
      ? "Transport"
      : /movie|cinema|game|bar|concert|book|netflix/.test(k)
        ? "Fun"
        : /pharm|gym|doctor|dentist|vitamin/.test(k)
          ? "Health"
          : /rent|electric|internet|water|repair|furniture/.test(k)
            ? "Housing"
            : "Other";
  return { name, amt, cat };
}

export const usd = (n: number, c = true) =>
  "₱" + n.toLocaleString("en-PH", { minimumFractionDigits: c ? 2 : 0, maximumFractionDigits: c ? 2 : 0 });

export const evCls = (k: string) => (k === "focus" ? "g" : k === "personal" ? "w" : "");

export const openTasks = (s: FernState): Task[] => s.tasks.filter((t) => !t.done);
export const todayEv = (s: FernState) => s.events.filter((v) => v.day === 0);
export const spent = (s: FernState) => s.money.tx.reduce((a, t) => a + t.amt, 0);
export const byCat = (s: FernState): [Category, number][] => {
  const o: Partial<Record<Category, number>> = {};
  s.money.tx.forEach((t) => (o[t.cat] = (o[t.cat] || 0) + t.amt));
  return (Object.entries(o) as [Category, number][]).sort((a, b) => b[1] - a[1]);
};
export const billsDue = (s: FernState): Bill[] => s.money.bills.filter((b) => !b.paid).sort((a, b) => a.due - b.due);
export const txDay = (d: number) =>
  d === 0 ? "Today" : d === -1 ? "Yesterday" : dateOf(d).toLocaleDateString("en-US", { month: "short", day: "numeric" });

export function streak(d: number[]) {
  let i = d.length - 1;
  if (!d[i]) i--;
  let c = 0;
  for (; i >= 0 && d[i]; i--) c++;
  return c;
}
export function bestStreak(d: number[]) {
  let b = 0;
  let c = 0;
  d.forEach((v) => {
    c = v ? c + 1 : 0;
    b = Math.max(b, c);
  });
  return b;
}
export const habitDone = (h: Habit) => h.d[h.d.length - 1];

export function nextSlot(s: FernState): number | null {
  let t = Math.max(480, Math.ceil(nowMin() / 30) * 30);
  while (t < 1140) {
    const e = t + 30;
    if (!s.events.some((v) => v.day === 0 && t < v.start + v.dur && e > v.start)) return t;
    t += 30;
  }
  return null;
}

export function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}
