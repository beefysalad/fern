export type AskTab = { id: "daily" | "weekly" | "schedule"; label: string; text: string; hint: string };

/** What to give Claude to write a briefing. Fern cannot write one itself. */
export const ASK_TABS: AskTab[] = [
  {
    id: "daily", label: "Daily", text: "/mcp__fern__daily_briefing",
    hint: "Run it in Claude Code. In the Claude app, say it in your own words: summarise my day from Slack and Jira and save it to Fern.",
  },
  { id: "weekly", label: "Weekly", text: "/mcp__fern__weekly_review", hint: "Best on a Friday. It only reads the last 7 days." },
  {
    id: "schedule", label: "Schedule", text: "Every weekday at 8:00, run /mcp__fern__daily_briefing",
    hint: "Say this to Claude and it sets up the recurring task. A briefing that runs on its own is not read by anyone first, so check the source before you act.",
  },
];
