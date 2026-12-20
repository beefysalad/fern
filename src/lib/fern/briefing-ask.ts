import type { Assistant } from "./assistant";
import { codexBriefingPrompt } from "./briefing-prompts";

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

const CODEX_SCHEDULE =
  "Every weekday at 8:00, run this for me:\n\n" + codexBriefingPrompt("DAILY");

/** The tabs for the chosen assistant. Claude uses its own slash commands; Codex gets the full prompt in plain words. */
export function askTabs(assistant: Assistant): AskTab[] {
  if (assistant !== "codex") return ASK_TABS;
  return [
    {
      id: "daily", label: "Daily", text: codexBriefingPrompt("DAILY"),
      hint: "Paste it into Codex. It reads your date from Fern first. If Codex cannot reach your other apps, it asks which ones to use.",
    },
    { id: "weekly", label: "Weekly", text: codexBriefingPrompt("WEEKLY"), hint: "Best on a Friday. It only reads the last 7 days." },
    {
      id: "schedule", label: "Schedule", text: CODEX_SCHEDULE,
      hint: "This only works if your Codex can schedule tasks. If it cannot, paste the daily prompt each morning. A briefing that runs on its own is not read by anyone first, so check the source before you act.",
    },
  ];
}
