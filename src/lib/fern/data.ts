import type { Category, FernState, ListName, WidgetKey } from "./types";

export const LISTS: Record<ListName, string> = {
  Work: "#2383e2",
  Personal: "#9065b0",
  Health: "#0f7b6c",
  Home: "#d9730d",
};

export const CAT: Record<Category, string> = {
  Housing: "#2383e2",
  Food: "#d9730d",
  Transport: "#9065b0",
  Fun: "#d44c47",
  Health: "#0f7b6c",
  Other: "#9a9893",
};

export const DEFAULT_ORDER: WidgetKey[] = ["focus", "schedule", "inbox", "reminders", "habits", "money"];

/** Deterministic pseudo-random habit history: 77 seeded days followed by the last 7. */
function mkH(last7: number[], seed: number, p: number): number[] {
  let x = seed;
  const r = () => (x = (x * 9301 + 49297) % 233280) / 233280;
  return [...Array(77)].map((): number => (r() < p ? 1 : 0)).concat(last7);
}

export function createInitialState(): FernState {
  return {
    list: "all",
    tab: "all",
    sel: "e1",
    order: [...DEFAULT_ORDER],
    wk: 0,
    tasks: [
      { id: 1, title: "Reply to landlord about lease renewal", due: 0, time: null, done: false, list: "Home", email: "e1" },
      { id: 2, title: "Review Q1 roadmap draft", due: 0, time: null, done: false, list: "Work" },
      { id: 3, title: "Submit expense report", due: 0, time: 1020, done: false, list: "Work" },
      { id: 4, title: "Call mom", due: 0, time: 1080, done: false, list: "Personal" },
      { id: 5, title: "Gym: lower body", due: 0, time: 450, done: true, list: "Health" },
      { id: 6, title: "Pay electricity bill", due: -1, time: null, done: false, list: "Home", email: "e3" },
      { id: 7, title: "Book dentist appointment", due: 1, time: null, done: false, list: "Health" },
      { id: 8, title: "Order birthday gift for Sam", due: 3, time: null, done: false, list: "Personal" },
      { id: 9, title: "Renew passport", due: 12, time: null, done: false, list: "Personal" },
    ],
    emails: [
      { id: "e1", from: "Marcus Webb", role: "Landlord", time: "8:12 AM", unread: true, subj: "Lease renewal for 14B", body: "Hi,\n\nYour lease ends on January 31. Could you let me know by end of day today whether you plan to renew? I'll send the paperwork over as soon as you confirm.\n\nThanks,\nMarcus", act: { title: "Reply to landlord about lease renewal", due: 0, list: "Home" }, added: true, col: "#2383e2" },
      { id: "e2", from: "Priya Nair", role: "Product", time: "7:40 AM", unread: true, subj: "Q1 roadmap: comments by Wednesday", body: "Morning,\n\nI've shared the Q1 roadmap draft. Could you add your comments by Wednesday so I can fold them in before the planning meeting?\n\nPriya", act: { title: "Comment on Q1 roadmap", due: 2, list: "Work" }, added: false, col: "#9065b0" },
      { id: "e3", from: "Northwind Energy", role: "Billing", time: "Yesterday", unread: false, subj: "Your December bill is ready", body: "Your statement for December is now available. Amount due: $84.20. Payment is due by December 6 to avoid a late fee.", act: { title: "Pay electricity bill", due: -1, list: "Home" }, added: true, col: "#d9730d" },
      { id: "e4", from: "Dr. Okafor's office", role: "Dental", time: "Yesterday", unread: true, subj: "Please confirm your appointment", body: "We have you down for a cleaning on Thursday at 9:00 AM. Please reply or call to confirm by tomorrow so we can hold the slot.", act: { title: "Confirm dentist appointment", due: 1, time: 540, list: "Health" }, added: false, col: "#0f7b6c" },
      { id: "e5", from: "Sam Torres", role: "Friend", time: "Sun", unread: false, subj: "Dinner Saturday?", body: "Hey! A few of us are getting dinner Saturday around 7. Are you in? Let me know so I can book a table.", act: { title: "Reply to Sam about Saturday dinner", due: 1, list: "Personal" }, added: false, col: "#d44c47" },
      { id: "e6", from: "SkyJet", role: "Travel", time: "Sat", unread: false, subj: "Check-in opens for your flight to Lisbon", body: "Online check-in opens 24 hours before departure. Check in early to choose your seat.", act: { title: "Check in for flight to Lisbon", due: 5, time: 540, list: "Personal" }, added: false, col: "#4a9ef0" },
      { id: "e7", from: "Figma", role: "Newsletter", time: "Fri", unread: false, subj: "Your weekly digest", body: "Here's what happened in your files this week. 14 comments, 3 new versions, and 2 files shared with you.", act: null, added: false, col: "#6f6e69" },
    ],
    events: [
      { id: "v1", title: "Standup", start: 570, dur: 30, day: 0, kind: "meeting" },
      { id: "v2", title: "Design review", start: 660, dur: 60, day: 0, kind: "meeting" },
      { id: "v3", title: "Call with Priya", start: 840, dur: 30, day: 0, kind: "meeting" },
      { id: "v4", title: "1:1 with manager", start: 990, dur: 30, day: 0, kind: "meeting" },
      { id: "v5", title: "Team retro", start: 900, dur: 60, day: -1, kind: "meeting" },
      { id: "v6", title: "Dentist cleaning", start: 540, dur: 60, day: 3, kind: "personal" },
      { id: "v7", title: "Sprint planning", start: 600, dur: 90, day: 1, kind: "meeting" },
      { id: "v8", title: "Q1 roadmap sync", start: 780, dur: 60, day: 2, kind: "meeting" },
      { id: "v9", title: "Focus: roadmap comments", start: 900, dur: 90, day: 2, kind: "focus" },
      { id: "v10", title: "Lunch with Sam", start: 720, dur: 60, day: 3, kind: "personal" },
      { id: "v11", title: "Demo prep", start: 630, dur: 60, day: 4, kind: "focus" },
      { id: "v12", title: "Dinner with friends", start: 1140, dur: 120, day: 5, kind: "personal" },
      { id: "v13", title: "Flight to Lisbon", start: 600, dur: 120, day: 6, kind: "personal" },
    ],
    habits: [
      { n: "Read 20 minutes", d: mkH([1, 1, 0, 1, 1, 1, 0], 3, 0.62) },
      { n: "Workout", d: mkH([1, 0, 1, 1, 0, 1, 1], 11, 0.55) },
      { n: "Water, 2 litres", d: mkH([0, 1, 1, 1, 1, 1, 0], 23, 0.7) },
      { n: "Meditate", d: mkH([0, 0, 1, 0, 1, 1, 0], 41, 0.4) },
    ],
    money: {
      budget: 2400,
      tx: [
        { id: 1, name: "Rent", cat: "Housing", amt: 1150, day: -6 },
        { id: 2, name: "Groceries", cat: "Food", amt: 96.4, day: -5 },
        { id: 3, name: "Metro card", cat: "Transport", amt: 40, day: -5 },
        { id: 4, name: "Dinner with Sam", cat: "Food", amt: 58.2, day: -3 },
        { id: 5, name: "Cinema", cat: "Fun", amt: 24, day: -3 },
        { id: 6, name: "Pharmacy", cat: "Health", amt: 18.75, day: -2 },
        { id: 7, name: "Coffee", cat: "Food", amt: 4.5, day: -1 },
        { id: 8, name: "Groceries", cat: "Food", amt: 72.1, day: -1 },
      ],
      bills: [
        { id: "b1", name: "Electricity", cat: "Housing", amt: 84.2, due: -1, paid: false, task: 6 },
        { id: "b2", name: "Internet", cat: "Housing", amt: 45, due: 3, paid: false },
        { id: "b3", name: "Phone", cat: "Housing", amt: 32, due: 9, paid: false },
        { id: "b4", name: "Car insurance", cat: "Transport", amt: 118, due: 15, paid: false },
      ],
      subs: [
        { name: "Netflix", amt: 15.49, renew: 2 },
        { name: "Spotify", amt: 11.99, renew: 6 },
        { name: "iCloud storage", amt: 2.99, renew: 11 },
        { name: "Gym", amt: 39, renew: 18 },
      ],
    },
  };
}

export const NAVMETA = {
  today: ["Today", "sun"],
  inbox: ["Inbox", "inbox"],
  tasks: ["Tasks", "tasks"],
  calendar: ["Calendar", "cal"],
  habits: ["Habits", "flame"],
  money: ["Money", "money"],
} as const;

export const BRANDS = ["Gmail", "Google Calendar", "Outlook", "Notion import", "Apple Reminders", "Todoist import", "Slack", "Linear", "Google Drive", "Fastmail"];
