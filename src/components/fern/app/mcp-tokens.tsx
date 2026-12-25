"use client";

import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createTokenAction, listTokensAction, revokeTokenAction, tokenActivityAction } from "@/app/actions/api-tokens";
import { MCP_AREAS, TOKEN_FORM_DEFAULTS, type McpArea } from "@/lib/fern/api-token-shape";
import { CODEX_TOKEN_PROMPT_POWERSHELL, CODEX_TOKEN_PROMPT_UNIX, codexTokenCommand, mcpCommand } from "@/lib/fern/mcp-command";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Choice } from "../fields";
import { ConnectionRow } from "./connection-row";
import { createTokenMutationOptions } from "./mcp-token-mutation";
import { AssistantPicker } from "../assistant-picker";
import { useAccountDay } from "../hooks/account";
import { useAssistant } from "../hooks/assistant";
import { useFern } from "../store";
import { qk } from "../../query-keys";

const AREA_LABEL: Record<McpArea, string> = { sleep: "Sleep", money: "Money", vault: "Vault", pages: "Pages", projects: "Projects" };
const EXPIRY = [
  { value: "30", label: "30 days" },
  { value: "90", label: "90 days" },
  { value: "never", label: "Never" },
] as const;

const when = (d: Date | string | null) =>
  d ? new Date(d).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : null;

function Activity({ id, userId }: { id: string; userId: string }) {
  const { data, isPending, isError } = useQuery({ queryKey: [...qk.tokens(userId), "activity", id], queryFn: () => tokenActivityAction(id) });
  if (isPending) return <p className="rv-empty">Loading…</p>;
  if (isError) return <p className="set-err">Could not load activity.</p>;
  if (!data.length) return <p className="rv-empty">No calls yet.</p>;
  return (
    <ul style={{ listStyle: "none", margin: "6px 0 0", padding: 0, display: "flex", flexDirection: "column", gap: 4, fontSize: 13 }}>
      {data.map((c, i) => (
        <li key={i} style={{ display: "flex", gap: 10 }}>
          <code>{c.tool}</code>
          <span className={c.ok ? undefined : "set-err"}>{c.ok ? "ok" : "failed"}</span>
          <span style={{ color: "var(--text-2)", marginLeft: "auto" }}>{when(c.at)}</span>
        </li>
      ))}
    </ul>
  );
}

/** A command shown as text (it holds no secret) with its own copy button. */
function CodeLine({ label, copyLabel, text, onCopy }: { label: string; copyLabel: string; text: string; onCopy: () => void }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
      <code aria-label={label} style={{ flex: "1 1 240px", minWidth: 0, overflowWrap: "anywhere", fontFamily: "var(--mono)", fontSize: 13, background: "var(--bg-soft)", border: "1px solid var(--line)", borderRadius: 10, padding: "8px 10px" }}>{text}</code>
      <button className="btn btn-s btn-sm" aria-label={copyLabel} onClick={onCopy}>Copy</button>
    </div>
  );
}

/** The "Connect an assistant" section: make, list and revoke API tokens for the MCP server. */
export function McpTokens({ onBusyChange }: { onBusyChange?: (busy: boolean) => void } = {}) {
  const { toast } = useFern();
  const qc = useQueryClient();
  const { userId } = useAccountDay();
  const key = qk.tokens(userId);
  const [assistant, setAssistant] = useAssistant();
  const list = useQuery({ queryKey: key, queryFn: listTokensAction, enabled: !!userId });

  const [name, setName] = useState("");
  const [readOnly, setReadOnly] = useState<boolean>(TOKEN_FORM_DEFAULTS.readOnly);
  const [areas, setAreas] = useState<McpArea[]>([...MCP_AREAS]);
  const [expiry, setExpiry] = useState<"30" | "90" | "never">(TOKEN_FORM_DEFAULTS.expiry);
  // The plain token lives only here, in this component's state. It is never put in the query cache.
  const [made, setMade] = useState<{ name: string; token: string } | null>(null);
  const [activityFor, setActivityFor] = useState<string | null>(null);
  const [openRows, setOpenRows] = useState<ReadonlySet<string>>(new Set());
  const [showExpired, setShowExpired] = useState(false);
  const [formChoice, setFormChoice] = useState(false);

  const heading = useRef<HTMLHeadingElement>(null);
  const [confirming, setConfirming] = useState<{ id: string; name: string } | null>(null);

  const holding = useRef(false);
  const create = useMutation({
    ...createTokenMutationOptions(() =>
      createTokenAction({ name, canWrite: !readOnly, areas, expiresInDays: expiry === "never" ? null : expiry === "30" ? 30 : 90 }),
    ),
    onSuccess: (r) => {
      setMade({ name: name.trim(), token: r.token });
      setFormChoice(false);
      queueMicrotask(() => create.reset()); // the plain token now lives only in component state
      setName("");
      void qc.invalidateQueries({ queryKey: key });
    },
    onError: () => {
      holding.current = false;
      onBusyChange?.(false);
      toast("Could not create the token. Check the name and try again.");
    },
  });
  const revoke = useMutation({
    mutationFn: (id: string) => revokeTokenAction(id),
    onSuccess: () => {
      toast("Token revoked");
      qc.removeQueries({ queryKey: qk.helpers(userId) });
      void qc.invalidateQueries({ queryKey: key });
      requestAnimationFrame(() => heading.current?.focus()); // the row that held the button is gone
    },
    onError: () => toast("Could not revoke the token. Please try again."),
  });

  // Tells the page only that a token is being made or waiting for Done, so it can keep this panel alive. Never the token.
  // Set synchronously when a create starts, released only by a failed create or Done, so a tab switch or a second
  // submit can never land before the page knows a token is being made.
  useEffect(() => () => onBusyChange?.(false), [onBusyChange]);

  // The command is only ever copied, never rendered. If the clipboard is unavailable the panel stays open
  // so the user can try again (for example after focusing the window); the token is not shown as a fallback.
  const copyText = (text: string, ok: string, retry: string) => {
    const fail = () => toast(`Could not copy. Click ${retry} to try again.`);
    if (!navigator.clipboard) return fail();
    return navigator.clipboard.writeText(text).then(() => toast(ok), fail);
  };
  const copyCommand = (text: string) => copyText(text, "Copied. Paste it into your terminal.", "Copy command");
  const copyToken = (text: string) => copyText(text, "Token copied. Paste it at the waiting prompt.", "Copy token");
  const codexCmd = (text: string) => copyText(text, "Copied. Paste it into your terminal.", "its Copy button");
  const toggleArea = (a: McpArea) => setAreas((cur) => MCP_AREAS.filter((x) => (x === a ? !cur.includes(a) : cur.includes(x))));

  const tokens = (list.data ?? []).filter((t) => !t.revokedAt);
  const hidden = (list.data?.length ?? 0) - tokens.length;
  // The browser clock only decides how an expiry is shown; the server still refuses expired tokens.
  const isExpired = (t: { expiresAt: Date | string | null }) => !!t.expiresAt && new Date(t.expiresAt) <= new Date();
  const active = tokens.filter((t) => !isExpired(t));
  const expired = tokens.filter(isExpired);
  const formShown = !made && ((list.isSuccess && tokens.length === 0) || formChoice);
  const toggleRow = (k: string) => setOpenRows((cur) => { const n = new Set(cur); if (!n.delete(k)) n.add(k); return n; });
  const row = (t: (typeof tokens)[number]) => {
    const exp = isExpired(t);
    const expiry = t.expiresAt ? `${exp ? "expired" : "expires"} ${when(t.expiresAt)}` : "never expires";
    const used = t.lastUsedAt ? `last used ${when(t.lastUsedAt)}` : "not used yet";
    return (
      <ConnectionRow
        key={t.id}
        id={`mcp-token-${t.id}`}
        name={t.name}
        meta={`${used[0].toUpperCase()}${used.slice(1)}, ${expiry}`}
        access={t.canWrite ? "Can make changes" : "Read only"}
        open={openRows.has(t.id)}
        onToggle={() => toggleRow(t.id)}
      >
        <div className="cx-line-t">
          <b>Token <code>{t.prefix}…</code></b>
          {t.areas.length ? t.areas.map((a) => AREA_LABEL[a]).join(", ") : "No extra areas"} · Created {when(t.createdAt)} · {expiry[0].toUpperCase()}{expiry.slice(1)}
        </div>
        <div className="cx-act">
          <button className="btn btn-s btn-sm" aria-expanded={activityFor === t.id} aria-controls={`mcp-token-act-${t.id}`} onClick={() => setActivityFor(activityFor === t.id ? null : t.id)}>Recent activity</button>
          <button className="btn btn-s btn-sm" disabled={revoke.isPending} aria-label={`Revoke ${t.name}`} onClick={() => setConfirming({ id: t.id, name: t.name })}>Revoke</button>
        </div>
        <div id={`mcp-token-act-${t.id}`}>{activityFor === t.id && <Activity id={t.id} userId={userId} />}</div>
      </ConnectionRow>
    );
  };
  const line = made && assistant === "claude" ? mcpCommand(window.location.origin, made.token) : "";

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <h3 ref={heading} tabIndex={-1} className="cx-h">Access tokens</h3>
      {made && (
        <div className="rv-set" role="status" aria-label="New token">
          <h3>Token for {made.name}</h3>
          <div style={{ margin: "4px 0 10px" }}><AssistantPicker value={assistant} onChange={setAssistant} /></div>
          <p className="set-err">This is a password. Do not paste it into a chat or share a screenshot of it.</p>
          {assistant === "codex" ? (
            <>
              <p>Follow these steps now. You cannot copy this token again after you press Done.</p>
              <ol style={{ margin: "8px 0 0", paddingLeft: 20, display: "flex", flexDirection: "column", gap: 12, fontSize: 14 }}>
                <li>
                  <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                    <span>In your terminal, run the line for your system. It waits for the token.</span>
                    <span style={{ color: "var(--text-2)", fontSize: 13 }}>On Mac or Linux (Bash or Zsh):</span>
                    <CodeLine label="Mac and Linux line" copyLabel="Copy Mac and Linux line" text={CODEX_TOKEN_PROMPT_UNIX} onCopy={() => void codexCmd(CODEX_TOKEN_PROMPT_UNIX)} />
                    <span style={{ color: "var(--text-2)", fontSize: 13 }}>On Windows, use PowerShell 7.2 or newer:</span>
                    <CodeLine label="PowerShell line" copyLabel="Copy PowerShell line" text={CODEX_TOKEN_PROMPT_POWERSHELL} onCopy={() => void codexCmd(CODEX_TOKEN_PROMPT_POWERSHELL)} />
                  </div>
                </li>
                <li>
                  <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                    <span>Copy the token, paste it into that waiting prompt and press Enter. The token itself is not shown.</span>
                    <button className="btn btn-s btn-sm" onClick={() => void copyToken(made.token)}>Copy token</button>
                  </div>
                </li>
                <li>
                  <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                    <span>In the same terminal window, run this:</span>
                    <CodeLine label="Codex connect command" copyLabel="Copy Codex connect command" text={codexTokenCommand(window.location.origin)} onCopy={() => void codexCmd(codexTokenCommand(window.location.origin))} />
                  </div>
                </li>
              </ol>
              <ul style={{ margin: "12px 0 0", paddingLeft: 20, display: "flex", flexDirection: "column", gap: 4, fontSize: 13, color: "var(--text-2)" }}>
                <li>The token is set only in that terminal window, and Codex must be started from it. To use Codex in a new window, run the first line again and paste the token. Fern will not show it again, so keep it in a password manager, or make a new one.</li>
                <li>For the Codex desktop app or an editor, use the browser sign-in above instead.</li>
                <li>This replaces any Codex server already named fern.</li>
              </ul>
            </>
          ) : (
            <>
              <p>Copy the command now. It will not be shown again.</p>
              <button className="btn btn-s btn-sm" onClick={() => void copyCommand(line)}>Copy command</button>
            </>
          )}
          <div style={{ marginTop: 12 }}>
            <button className="btn btn-a btn-sm" onClick={() => { setMade(null); create.reset(); holding.current = false; onBusyChange?.(false); }}>Done</button>
          </div>
        </div>
      )}

      {list.isError ? (
        <p className="set-err">Could not load your tokens. Please refresh.</p>
      ) : list.isPending ? (
        <p className="rv-empty">Loading…</p>
      ) : tokens.length === 0 ? (
        <p className="rv-empty">No tokens yet. A token lets an assistant like Claude Code or Codex reach your Fern over MCP.</p>
      ) : (
        <>
          {active.length > 0 && <ul className="cx-list">{active.map(row)}</ul>}
          {expired.length > 0 && (
            <>
              <div>
                <button className="btn btn-s btn-sm cx-tap" aria-expanded={showExpired} aria-controls="mcp-token-expired" onClick={() => setShowExpired(!showExpired)}>
                  {showExpired ? "Hide expired" : `Show ${expired.length} expired`}
                </button>
              </div>
              <ul id="mcp-token-expired" className="cx-list" hidden={!showExpired}>{expired.map(row)}</ul>
            </>
          )}
        </>
      )}

      {hidden > 0 && <p style={{ color: "var(--text-3)", fontSize: 13, margin: 0 }}>{hidden} revoked {hidden === 1 ? "token" : "tokens"} hidden</p>}

      <AlertDialog open={!!confirming} onOpenChange={(o) => { if (!o) setConfirming(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Revoke {confirming?.name}?</AlertDialogTitle>
            <AlertDialogDescription>Anything using it stops working right away.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => { if (confirming) revoke.mutate(confirming.id); setConfirming(null); }}>Revoke</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {tokens.length > 0 && !made && (
        <div>
          <button className="btn btn-s btn-sm cx-tap" aria-expanded={formShown} aria-controls="mcp-token-form" onClick={() => setFormChoice(!formChoice)}>
            {formShown ? "Close" : "New token"}
          </button>
        </div>
      )}

      <form
        id="mcp-token-form"
        hidden={!formShown}
        className="cx-form"
        onSubmit={(e) => { e.preventDefault(); if (holding.current || made || !name.trim()) return; holding.current = true; onBusyChange?.(true); create.mutate(); }}
        style={{ display: formShown ? "flex" : "none", flexDirection: "column", gap: 12, maxWidth: 420 }}
      >
        <b style={{ fontSize: 14 }}>New token</b>
        <label htmlFor="mcp-token-name" style={{ fontSize: 13, color: "var(--text-2)" }}>Name</label>
        <input
          id="mcp-token-name"
          className="set-sel"
          style={{ padding: "0 14px", font: "inherit", color: "inherit" }}
          aria-label="Token name"
          placeholder="Name, for example Laptop"
          maxLength={60}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <label style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 14 }}>
          <button type="button" className={"rm-sw" + (readOnly ? " on" : "")} role="switch" aria-checked={readOnly} aria-label="Read-only" onClick={() => setReadOnly(!readOnly)}><i /></button>
          Read-only
        </label>
        <div role="group" aria-label="Areas" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {MCP_AREAS.map((a) => (
            <label key={a} style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 14 }}>
              <button type="button" className={"rm-sw" + (areas.includes(a) ? " on" : "")} role="switch" aria-checked={areas.includes(a)} aria-label={AREA_LABEL[a]} onClick={() => toggleArea(a)}><i /></button>
              {AREA_LABEL[a]}
            </label>
          ))}
          {areas.length === 0 && <p style={{ color: "var(--text-2)", fontSize: 13, margin: 0 }}>With no areas, this token only reaches tools that are not tied to one (tasks, events and so on).</p>}
        </div>
        <label htmlFor="mcp-token-expiry" style={{ fontSize: 13, color: "var(--text-2)" }}>Expires</label>
        <Choice id="mcp-token-expiry" value={expiry} onChange={setExpiry} options={EXPIRY} ariaLabel="Expires" />
        <div>
          <button className="btn btn-a btn-sm" type="submit" disabled={!name.trim() || create.isPending}>Create token</button>
        </div>
      </form>
    </div>
  );
}
