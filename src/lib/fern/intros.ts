import { z } from "zod";

/** The pages that have a first-visit intro, in sidebar order. Also the allowlist for `Preference.introsSeen`. */
export const INTRO_PAGES = ["today", "virtual-home", "tasks", "projects", "calendar", "pages", "briefings", "vault", "passwords", "flow", "habits", "sleep", "money"] as const;
export type IntroPage = (typeof INTRO_PAGES)[number];

/** One spotlight stop. `target` matches a `data-tour` attribute on the page; `optional` stops need data a new account lacks. */
export type TourStop = { target: string; title: string; body: string; optional?: boolean };
export type Intro = {
  /** One line for the onboarding "Your studio" step. */
  summary: string;
  title: string;
  body: string;
  stops: TourStop[];
};

/** Every word of the intro cards and spotlight tours, in one place. */
export const INTROS: Record<IntroPage, Intro> = {
  passwords: {
    summary: "Passwords encrypted in your browser, with a master password and recovery key.",
    title: "These are your Passwords",
    body: "Save a name and password, then copy it when you need it. Choose a master password and keep your recovery key somewhere safe outside Fern. Lose both and Fern cannot recover your saved passwords.",
    stops: [
      { target: "passwords", title: "A separate place for passwords", body: "It locks when you leave this page and after five idle minutes. Keep your recovery key somewhere safe outside Fern." },
    ],
  },
  today: {
    summary: "Your day at a glance: events, tasks due, habits and bills.",
    title: "This is Today",
    body: "Your day in one column: what's on, what's due, your habits and any bills. Start here each morning.",
    stops: [
      { target: "quick-add", title: "Add from anywhere", body: "Press Ctrl K and type something like \"call mom tomorrow 6pm\". Fern picks out the day and time." },
      { target: "today-chips", title: "Your day in numbers", body: "Events left, tasks due and habits to go." },
      { target: "sidebar", title: "Every page lives here", body: "Go to any page from here. The number beside Today is what's due." },
    ],
  },
  "virtual-home": {
    summary: "A small home you walk around in, on a computer.",
    title: "This is your Virtual Home",
    body: "A small home inside Fern, with a character of your own to walk around in it. It needs a computer, so you won't see it on your phone.",
    stops: [
      { target: "virtual-home", title: "Walk around", body: "Use W, A, S and D or the arrow keys, or click where you want to go. Next to the bed, the PC, the TV and more, press E to use it." },
    ],
  },
  pages: {
    summary: "Notes and docs, nested as deep as you like.",
    title: "This is Pages",
    body: "Notes and docs for anything. Put pages inside pages, and pin one to Today to keep it close.",
    stops: [
      { target: "pages-new", title: "Start a page", body: "It saves as you type. Type / for headings, to-dos and tables." },
      { target: "pages-search", title: "Find any page", body: "Search by title or by what's written inside." },
      { target: "pages-trash", title: "Deleted pages wait here", body: "Restore them, or delete them for good." },
    ],
  },
  briefings: {
    summary: "What your assistant wrote about your day or week, kept for 30 days.",
    title: "These are your Briefings",
    body: "Your assistant reads your other apps, like Jira and Slack, and writes you a summary. Fern keeps the text it copies from those apps for 30 days, and lets you turn any line into a task. Tasks and pages you make from a briefing stay after the briefing is deleted.",
    stops: [
      { target: "briefings-new", title: "Ask your assistant for one", body: "Fern cannot write a briefing itself. This shows you what to say to your assistant." },
      { target: "briefings-filter", title: "Daily or weekly", body: "Filter the list by the kind of briefing." },
      { target: "briefings-detail", title: "Read it, then act", body: "Turn any line into a task, mark it handled, save the briefing as a page, or delete it.", optional: true },
    ],
  },
  vault: {
    summary: "Links, movies and series to get to later, sorted by how long they take.",
    title: "This is your Vault",
    body: "Save links, movies and series you want to get to later. When you have a free moment, tell it how much time you have and it shows what fits.",
    stops: [
      { target: "vault-add", title: "Save anything here", body: "Paste a link or type a movie or series name. Fern fills in the title, poster and length." },
      { target: "vault-types", title: "Filter by type", body: "Movies, series, videos or articles.", optional: true },
      { target: "vault-time", title: "Pick by the time you have", body: "Only things that fit show. Items with no known length stay out of the way.", optional: true },
    ],
  },
  tasks: {
    summary: "Every open task across your lists, as a list or a board.",
    title: "This is All tasks",
    body: "Every open task across your lists, in one place. Sort them by when they're due, or move them across a board.",
    stops: [
      { target: "tasks-example", title: "A few to get you going", body: "Fern added these when you finished the welcome. Check one off, edit it, or delete the ones you don't want.", optional: true },
      { target: "tasks-tabs", title: "All, Today, Upcoming, Completed", body: "Switch what you're looking at." },
      { target: "tasks-view", title: "List or Board", body: "The same tasks, two ways to see them." },
      { target: "tasks-new", title: "New task", body: "Add a due date, a list and a reminder." },
    ],
  },
  projects: {
    summary: "The things you are building, one ticket at a time.",
    title: "This is Projects",
    body: "Track the things you are building, one ticket at a time. Tickets stay out of your tasks until you put one on Today.",
    stops: [
      { target: "projects-new", title: "Start with a project", body: "Give it a name and a short code. Tickets get numbers like FERN-12." },
    ],
  },
  calendar: {
    summary: "Your week of events. Connect Google Calendar in Settings.",
    title: "This is Calendar",
    body: "Your week of events. Connect Google Calendar in Settings and your events show up here too.",
    stops: [
      { target: "cal-week", title: "Move between weeks", body: "The arrows step a week at a time. Today jumps back to this week." },
      { target: "cal-new", title: "New event", body: "Give it a time and Fern can remind you." },
    ],
  },
  habits: {
    summary: "Small things you repeat, ticked off each day.",
    title: "This is Habits",
    body: "Small things you want to do again and again. Tick them off each day and watch your week fill in.",
    stops: [
      { target: "habit-example", title: "Two habits to try", body: "Fern added these to start. Tap one to mark it done, or edit and delete them.", optional: true },
      { target: "habits-add", title: "Add a habit", body: "Pick the days it's for, and a daily amount if it has one." },
      { target: "habit-card", title: "Mark done or skip today", body: "Skipping a day doesn't break your streak.", optional: true },
      { target: "habits-week", title: "Your week", body: "The share of habits done, over the last 8 weeks.", optional: true },
    ],
  },
  flow: {
    summary: "Focus on one task at a time, and see where the time went.",
    title: "This is Flow",
    body: "Press Focus on any task to start a timed session on it. When time is up, Fern asks if you finished, and the task keeps its running total. This page is the history.",
    stops: [
      { target: "flow-timer", title: "Or start from here", body: "Pick a length and press play. Start from a task's Focus button and the session is named after it." },
      { target: "flow-lists", title: "Or start on a list", body: "One tap starts a session tagged with that list." },
      { target: "flow-today", title: "Today's sessions", body: "Every finished session lands here and in Your day on Today." },
      { target: "flow-tasks", title: "Time by task", body: "The tasks you gave the most focus this week, with how many sessions each took.", optional: true },
    ],
  },
  sleep: {
    summary: "How much sleep you owe, and how steady your bedtime is.",
    title: "This is Sleep",
    body: "Each morning Fern guesses last night from when you last used it and when you came back. Confirm it in one tap, or fix it.",
    stops: [
      { target: "sleep-log", title: "Log a night", body: "Or tap Going to bed at night, and Fern fills in the rest by morning." },
      { target: "sleep-debt", title: "What you owe", body: "Sleep you missed over the last 14 nights. Tonight's bedtime pays some back." },
      { target: "sleep-chart", title: "Your nights", body: "Tap any night to fix it, or an empty one to log it." },
    ],
  },
  money: {
    summary: "Bills and subscriptions, in the order they hit.",
    title: "This is Money",
    body: "Bills and subscriptions, in the order they leave your account, so nothing surprises you.",
    stops: [
      { target: "money-example", title: "A sample subscription", body: "New accounts start with a Netflix example so this page isn't empty. Edit it or delete it, then add your own.", optional: true },
      { target: "money-add", title: "Add a bill or subscription", body: "Set when it's due and how often it repeats." },
      { target: "money-upcoming", title: "Coming up", body: "Everything due, soonest first. Mark a bill paid once it's done." },
      { target: "money-subs", title: "Subscription review", body: "Everything that renews, by yearly cost." },
    ],
  },
};

export const isIntroPage = (v: unknown): v is IntroPage => typeof v === "string" && (INTRO_PAGES as readonly string[]).includes(v);

const pageSchema = z.enum(INTRO_PAGES);

/** Validates untrusted client input. Throws on anything outside the allowlist. */
export function parseIntroPage(raw: unknown): IntroPage {
  return pageSchema.parse(raw);
}

/** Keeps only known page keys, once each, in sidebar order. Stored values are plain text, so this cleans them on read. */
export function cleanIntrosSeen(stored: readonly string[]): IntroPage[] {
  const set = new Set(stored);
  return INTRO_PAGES.filter((p) => set.has(p));
}

/** The stops whose target is on screen right now. `present` is asked once per stop, in order. */
export function presentStops(stops: readonly TourStop[], present: (target: string) => boolean): TourStop[] {
  return stops.filter((s) => present(s.target));
}

/** The intro card shows only once the saved list has loaded (so returning people never see a flash) and the page is unseen. */
export function shouldShowIntro(page: IntroPage, seen: readonly IntroPage[] | null | undefined): boolean {
  return seen != null && !seen.includes(page);
}
