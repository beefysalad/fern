"use client";

import { useState, useSyncExternalStore } from "react";
import { mcpOAuthCommand } from "@/lib/fern/mcp-command";

type Ask = { chip: string; say: string; tool: string; args: string; done: string };

// Each example is something the real tools do (log_habit, going_to_bed, add_task, update_task, pay_bill, add_vault_item, create_page, get_today).
const ASKS: Ask[] = [
  { chip: "Log water", say: "I drank 1 liter of water", tool: "log_habit", args: "Daily Water Intake · +1 L", done: "Added 1 liter to today's total, not the whole goal." },
  { chip: "Going to bed", say: "I'm going to bed", tool: "going_to_bed", args: "Sleep · now", done: "Noted. Fern uses it to guess your sleep in the morning." },
  { chip: "Add a task", say: "Add a task: renew my passport by Friday", tool: "add_task", args: "Renew my passport · Friday", done: "Added to your tasks." },
  { chip: "Move a task", say: "Push the passport task to Monday at 9", tool: "update_task", args: "Renew my passport · Monday 09:00", done: "Changed the date and time. Nothing else moved." },
  { chip: "Pay a bill", say: "I paid the Netflix bill", tool: "pay_bill", args: "Netflix · 3200", done: "Marked paid and recorded the expense in Money." },
  { chip: "Save a movie", say: "I'm planning to watch Godzilla (2014)", tool: "add_vault_item", args: "Movie · Godzilla (2014)", done: "Saved to your Vault." },
  { chip: "Write a page", say: "Make a page listing free AI certifications", tool: "create_page", args: "Free AI certifications", done: "Created a page in Pages." },
  { chip: "Ask what's on", say: "What's on my plate today?", tool: "get_today", args: "tasks · habits · bills", done: "Read today's list. Nothing changed." },
];

const subscribe = () => () => {};

/** The landing's Claude Code preview: pick something to tell your assistant and see what Fern does with it. */
export function McpDemo() {
  const [i, setI] = useState(0);
  const origin = useSyncExternalStore(subscribe, () => window.location.origin, () => "");
  const where = origin || "<your Fern address>";
  const command = mcpOAuthCommand(where);
  const codexCommand = mcpOAuthCommand(where, "codex");
  const a = ASKS[i];
  return (
    <div className="mcpd">
      <div className="mcpd-chips" role="group" aria-label="Things to tell your assistant">
        {ASKS.map((x, n) => (
          <button key={x.chip} type="button" aria-pressed={i === n} className={"vd-chip" + (i === n ? " on" : "")} onClick={() => setI(n)}>
            {x.chip}
          </button>
        ))}
      </div>
      <div className="mcpd-term" aria-live="polite">
        <div key={i} className="mcpd-play">
          <p className="mcpd-say">
            <span aria-hidden="true">&gt;</span> {a.say}
          </p>
          <p className="mcpd-tool">
            <b>{a.tool}</b> <small>{a.args}</small>
          </p>
          <p className="mcpd-done">{a.done}</p>
        </div>
      </div>
      <p className="mcpd-cmd-l">Connect Claude Code</p>
      <code className="mcpd-cmd">{command}</code>
      <p className="mcpd-cmd-l" style={{ marginTop: 12 }}>Connect Codex</p>
      <code className="mcpd-cmd">{codexCommand}</code>
    </div>
  );
}
