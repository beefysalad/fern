"use client";

import { useState, useSyncExternalStore } from "react";
import { mcpOAuthCommand } from "@/lib/fern/mcp-command";

type Ask = { chip: string; say: string; tool: string; args: string; done: string };

// Each example is something the real tools do (add_bill, add_task, add_vault_item, create_page, get_today).
const ASKS: Ask[] = [
  { chip: "Add a bill", say: "Add a Netflix bill for tomorrow, 3200", tool: "add_bill", args: "Netflix · 3200 · due tomorrow", done: "Added an unpaid bill to Money." },
  { chip: "Add a task", say: "Add a task: renew my passport by Friday", tool: "add_task", args: "Renew my passport · Friday", done: "Added to your tasks." },
  { chip: "Save a movie", say: "I'm planning to watch Godzilla (2014)", tool: "add_vault_item", args: "Movie · Godzilla (2014)", done: "Saved to your Vault." },
  { chip: "Write a page", say: "Make a page listing free AI certifications", tool: "create_page", args: "Free AI certifications", done: "Created a page in Pages." },
  { chip: "Ask what's on", say: "What's on my plate today?", tool: "get_today", args: "tasks · habits · bills", done: "Read today's list. Nothing changed." },
];

const subscribe = () => () => {};

/** The landing's Claude Code preview: pick something to tell Claude and see what Fern does with it. */
export function McpDemo() {
  const [i, setI] = useState(0);
  const origin = useSyncExternalStore(subscribe, () => window.location.origin, () => "");
  const command = mcpOAuthCommand(origin || "<your Fern address>");
  const a = ASKS[i];
  return (
    <div className="mcpd">
      <div className="mcpd-chips" role="group" aria-label="Things to tell Claude">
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
      <p className="mcpd-cmd-l">Connect once</p>
      <code className="mcpd-cmd">{command}</code>
    </div>
  );
}
