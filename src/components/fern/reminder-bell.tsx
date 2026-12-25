"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { leadLabel, wallParts, type ReminderItem } from "@/lib/fern/reminders";
import { fmt } from "@/lib/fern/utils";
import { Icon, type IconName } from "./icon";
import { useFern } from "./store";
import { useHabits } from "./hooks/habits";
import { PayAmount } from "./app/inline-ask";
import { useMoney } from "./hooks/money";
import { useReminders } from "./hooks/reminders";

const NOTIFY_KEY = "fern.reminders.notify";
const listeners = new Set<() => void>();
const subscribe = (cb: () => void) => { listeners.add(cb); window.addEventListener("storage", cb); return () => { listeners.delete(cb); window.removeEventListener("storage", cb); }; };
const readNotify = () => { try { return localStorage.getItem(NOTIFY_KEY) === "1"; } catch { return false; } };
const supported = () => typeof Notification !== "undefined";

/** Whether to also pop a browser notification when a reminder fires. Per browser, since permission is too. */
function useNotifyPreference() {
  const on = useSyncExternalStore(subscribe, readNotify, () => false);
  const permission = useSyncExternalStore(subscribe, () => (supported() ? Notification.permission : "denied"), () => "default");
  const set = useCallback(async (next: boolean) => {
    if (next && supported() && Notification.permission === "default") await Notification.requestPermission();
    const granted = !supported() ? false : Notification.permission === "granted";
    try { localStorage.setItem(NOTIFY_KEY, next && granted ? "1" : "0"); } catch {}
    listeners.forEach((l) => l());
  }, []);
  return { on: on && permission === "granted", permission, set };
}

/**
 * Pops a system notification, through Fern's service worker when it is running (Android allows no other way, and
 * a tap then brings Fern forward), otherwise with `new Notification()`. A notification that cannot be shown is
 * skipped: the toast and the bell still show the reminder, and nothing may crash the page.
 */
export function showNotification(title: string, options: NotificationOptions): void {
  const fromPage = () => {
    try {
      new Notification(title, options);
    } catch {
      /* Not allowed here (Android Chrome without a service worker): the toast and the bell still show it. */
    }
  };
  const workers = typeof navigator === "undefined" ? undefined : navigator.serviceWorker;
  if (!workers) return fromPage();
  void workers.getRegistration()
    .then((reg) => (reg ? reg.showNotification(title, { icon: "/icons/icon-192.png", ...options }) : fromPage()))
    .catch(fromPage);
}

const ICON: Record<ReminderItem["target"]["type"], IconName> = { TASK: "tasks", EVENT: "cal", BILL: "money", SUBSCRIPTION: "repeat", HABIT: "flame" };

/** Tells you the moment a reminder fires while Fern is open: a toast, and a browser notification if you turned those on. */
function useReminderAlerts(items: ReminderItem[], wall: number | null, notify: boolean) {
  const { toast } = useFern();
  const seen = useRef(new Set<string>());
  useEffect(() => {
    if (wall == null) return;
    for (const item of items) {
      if (item.state !== "now" || !item.unread) continue;
      const id = item.key + "@" + item.fireAt;
      if (seen.current.has(id)) continue;
      seen.current.add(id);
      // Anything that fired before this page opened is already waiting under the bell; only announce fresh ones.
      if (wall - item.fireAt > 2) continue;
      toast("Reminder: " + item.headline);
      if (notify && supported() && Notification.permission === "granted") showNotification(item.headline, { body: item.target.detail ?? "Fern", tag: id });
    }
  }, [items, wall, notify, toast]);
}

function Row({ item, today, close }: { item: ReminderItem; today: string; close: () => void }) {
  const { dismiss, snooze, markRead } = useReminders();
  const { toggleTask } = useFern();
  const { pay, money } = useMoney();
  const [asking, setAsking] = useState(false);
  const { toggle } = useHabits();
  const t = item.target;
  const fired = item.state === "now";
  const bill = t.type === "BILL" ? money.bills.find((b) => b.id === t.id) : undefined;
  const sub = t.detail ?? leadLabel(item.rule, t);
  return (
    <div className={"rm-row" + (item.unread && fired ? " un" : "")}>
      <span className={"rm-dot" + (item.unread && fired ? " on" : "")} aria-hidden="true" />
      <span className={"rm-ic rm-t-" + t.type.toLowerCase()} aria-hidden="true"><Icon n={ICON[t.type]} /></span>
      <div className="rm-bd">
        <b>{item.headline}</b>
        <span>{sub}{!fired ? " · " + whenLabel(item.fireAt, today) : ""}</span>
        <div className="rm-ac">
          {fired && t.type === "EVENT" && t.url && <a className="btn btn-a btn-sm" href={t.url} target="_blank" rel="noopener noreferrer" onClick={() => { markRead(item); close(); }}>Join</a>}
          {fired && t.type === "BILL" && <button className="btn btn-a btn-sm" onClick={() => (bill?.varies ? setAsking(true) : pay(t.id))}>Mark paid</button>}
          {fired && t.type === "TASK" && <button className="btn btn-a btn-sm" onClick={() => toggleTask(t.id)}>Done</button>}
          {fired && t.type === "HABIT" && <button className="btn btn-a btn-sm" onClick={() => toggle(t.id, today)}>Mark done</button>}
          <button className="btn btn-s btn-sm" onClick={() => snooze(item)}>{fired ? "Snooze 1 hour" : "Snooze"}</button>
          {fired && <button className="btn btn-s btn-sm" onClick={() => dismiss(item)}>Dismiss</button>}
        </div>
        {asking && bill && <PayAmount name={t.title} amount={bill.amt} onPay={(cents) => { setAsking(false); pay(t.id, cents); }} onCancel={() => setAsking(false)} />}
      </div>
    </div>
  );
}

/** "tomorrow 9:00 AM" for a moment relative to today. */
function whenLabel(fire: number, today: string): string {
  const { ymd, minutes } = wallParts(fire);
  const days = Math.round((Date.parse(ymd) - Date.parse(today)) / 86_400_000);
  return `${days === 0 ? "today" : days === 1 ? "tomorrow" : wallLabel(ymd)} ${fmt(minutes)}`;
}
const wallLabel = (ymd: string) => new Date(ymd + "T00:00:00Z").toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" });

export function ReminderBell() {
  const { items, unread, readAll, now, today } = useReminders();
  const notify = useNotifyPreference();
  useReminderAlerts(items, now?.wall ?? null, notify.on);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);

  // Move focus into the panel when it opens, and back to the bell when it closes with Escape.
  useEffect(() => {
    if (open) pop.current?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open]);

  const fired = items.filter((i) => i.state === "now");
  const soon = items.filter((i) => i.state === "soon").slice(0, 6);
  const count = unread.length;
  return (
    <div className="rm-bell" ref={box}>
      <button ref={button} className="icon-btn" aria-label={count ? `Reminders, ${count} new` : "Reminders"} aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen((v) => !v)}>
        <Icon n="bell" />
        {count > 0 && <span className="rm-badge">{count > 9 ? "9+" : count}</span>}
      </button>
      {open && today && (
        <div className="rm-pop" role="dialog" aria-label="Reminders" tabIndex={-1} ref={pop}>
          <div className="rm-hd">
            <h3>Reminders</h3>
            {count > 0 && <span className="rm-new">{count} new</span>}
            {count > 0 && <button className="rm-all" onClick={() => readAll(unread)}>Mark all read</button>}
          </div>
          <div className="rm-scroll">
            {fired.length > 0 && <div className="rm-gh">Now</div>}
            {fired.map((i) => <Row key={i.key} item={i} today={today} close={() => setOpen(false)} />)}
            {soon.length > 0 && <div className="rm-gh">Coming up</div>}
            {soon.map((i) => <Row key={i.key} item={i} today={today} close={() => setOpen(false)} />)}
            {items.length === 0 && (
              <div className="rm-empty">
                <Icon n="bell" />
                <b>You are all caught up.</b>
                <span>Set a reminder on a task, event, bill, subscription or habit and it shows up here.</span>
              </div>
            )}
          </div>
          {supported() && (
            <div className="rm-ft">
              <div>
                <b>Browser notifications</b>
                <span>{notify.permission === "denied" ? "Blocked in this browser. Allow notifications for this site to use them." : "A popup when a reminder fires while Fern is open in a tab."}</span>
              </div>
              <button className={"rm-sw" + (notify.on ? " on" : "")} role="switch" aria-checked={notify.on} aria-label="Browser notifications" disabled={notify.permission === "denied"} onClick={() => void notify.set(!notify.on)}><i /></button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
