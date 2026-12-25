"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { disconnectUnusedAction, fetchGrantsAction, revokeGrantAction } from "@/app/actions/oauth-grants";
import { groupConnections, groupUsageText, usageText, viaText, type Connection, type ConnectionGroup } from "@/lib/fern/connections";
import type { McpArea } from "@/lib/fern/api-token";
import { CODEX_LOGIN_COMMAND, mcpOAuthCommand } from "@/lib/fern/mcp-command";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { assistantLogo } from "@/lib/fern/assistant-logo";
import { ConnectionRow } from "./connection-row";
import { AssistantPicker } from "../assistant-picker";
import { useAccountDay } from "../hooks/account";
import { useAssistant } from "../hooks/assistant";
import { useFern } from "../store";
import { qk } from "../../query-keys";

const AREA_LABEL: Record<McpArea, string> = { sleep: "Sleep", money: "Money", vault: "Vault", pages: "Pages", projects: "Projects" };

/** "Dec 18", with the year when it is not this year. */
const day = (d: Date | string) => {
  const x = new Date(d);
  return x.toLocaleDateString("en-US", x.getFullYear() === new Date().getFullYear() ? { month: "short", day: "numeric" } : { month: "short", day: "numeric", year: "numeric" });
};
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const SHOWN = 5;
const CHUNK = 100;

/** The OAuth connect command (it holds no secret, so it is shown as text) and the three steps to finish connecting. */
export function McpConnect() {
  const { toast } = useFern();
  // Same source as the token command: the origin the user is on, which is localhost:3000 in local dev.
  const origin = useSyncExternalStore(() => () => {}, () => window.location.origin, () => "");
  const [assistant, setAssistant] = useAssistant();
  const command = mcpOAuthCommand(origin, assistant);
  const copy = () => {
    const fail = () => toast("Could not copy. Select the command and copy it by hand.");
    if (!navigator.clipboard) return fail();
    return navigator.clipboard.writeText(command).then(() => toast("Copied. Paste it into your terminal."), fail);
  };
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12, maxWidth: 640 }}>
      <div><AssistantPicker value={assistant} onChange={setAssistant} /></div>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <code
          aria-label="Connect command"
          style={{ flex: "1 1 280px", minWidth: 0, overflowWrap: "anywhere", fontFamily: "var(--mono)", fontSize: 13, background: "var(--bg-soft)", border: "1px solid var(--line)", borderRadius: 10, padding: "10px 12px" }}
        >
          {command}
        </code>
        <button className="btn btn-s btn-sm" onClick={() => void copy()}>Copy</button>
      </div>
      {assistant === "codex" ? (
        <ol style={{ margin: 0, paddingLeft: 20, display: "flex", flexDirection: "column", gap: 4, fontSize: 14, color: "var(--text-2)" }}>
          <li>Run this in your terminal. Your browser opens on Fern.</li>
          <li>Choose what Codex may do and click Allow. Changes start switched off. Turn on &ldquo;Allow changes&rdquo; if you want Codex to add things or write briefings.</li>
          <li>If the browser did not open, or Codex later asks you to sign in again, run <code style={{ overflowWrap: "anywhere" }}>{CODEX_LOGIN_COMMAND}</code>.</li>
        </ol>
      ) : (
        <ol style={{ margin: 0, paddingLeft: 20, display: "flex", flexDirection: "column", gap: 4, fontSize: 14, color: "var(--text-2)" }}>
          <li>Run this in your terminal.</li>
          <li>In Claude Code type <code>/mcp</code> and choose Authenticate.</li>
          <li>Approve on the Fern page that opens.</li>
        </ol>
      )}
    </div>
  );
}

function groupMeta(g: ConnectionGroup, now: Date) {
  const usage = groupUsageText(g, now);
  const first = g.connections.length === 1 ? usage : `${g.connections.length} connections, ${usage.charAt(0).toLowerCase()}${usage.slice(1)}`;
  const via = viaText(g.via);
  return via ? `${first}, ${via}` : first;
}

function GroupBody({ g, now, busy, onOne, onUnused }: {
  g: ConnectionGroup;
  now: Date;
  busy: boolean;
  onOne: (c: Connection) => void;
  onUnused: (g: ConnectionGroup) => void;
}) {
  const [all, setAll] = useState(false);
  const showAll = g.connections.length > SHOWN && !all;
  const firstNew = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (all) firstNew.current?.focus(); }, [all]);
  const shown = all ? g.connections : g.connections.slice(0, SHOWN);
  return (
    <>
      {shown.map((c, i) => (
        <div key={c.id} className="cx-line">
          <div className="cx-line-t">
            <b>Connected {day(c.approvedAt)}</b>
            {usageText(c, now)} · {c.canWrite ? "Can make changes" : "Read only"} · {c.areas.length ? c.areas.map((a) => AREA_LABEL[a]).join(", ") : "No extra areas"}
          </div>
          <button ref={i === SHOWN ? firstNew : undefined} className="btn btn-s btn-sm" disabled={busy} aria-label={`Disconnect ${g.name}, connected ${day(c.approvedAt)}`} onClick={() => onOne(c)}>
            Disconnect
          </button>
        </div>
      ))}
      {(showAll || g.unusedIds.length > 0) && (
        <div className="cx-act">
          {showAll && <button className="btn btn-s btn-sm" onClick={() => setAll(true)}>Show all {g.connections.length}</button>}
          {g.unusedIds.length > 0 && (
            <button className="btn btn-s btn-sm" disabled={busy} onClick={() => onUnused(g)}>
              Disconnect {plural(g.unusedIds.length, "unused connection")}
            </button>
          )}
        </div>
      )}
    </>
  );
}

/** Apps the user connected over OAuth: one row per app, its connections inside, and the setup steps folded away once something is connected. */
export function McpApps() {
  const { toast } = useFern();
  const qc = useQueryClient();
  const { userId } = useAccountDay();
  const key = qk.grants(userId);
  const list = useQuery({ queryKey: key, queryFn: fetchGrantsAction, enabled: !!userId });
  const [one, setOne] = useState<{ id: string; name: string; date: string } | null>(null);
  const [unused, setUnused] = useState<{ ids: string[]; name: string } | null>(null);
  const [openRows, setOpenRows] = useState<ReadonlySet<string>>(new Set());
  // Setup: whether the page first loaded with something connected decides the start state, once. After that only the person decides.
  const [startOpen, setStartOpen] = useState<boolean | null>(null);
  const [setupChoice, setSetupChoice] = useState<boolean | null>(null);
  // Set once, from the first successful load. Later loads (and disconnecting the last app) never change it.
  if (startOpen === null && list.isSuccess) setStartOpen(list.data.length === 0);
  const heading = useRef<HTMLHeadingElement>(null);

  const data = list.data;
  const now = useMemo(() => new Date(), [data]); // eslint-disable-line react-hooks/exhaustive-deps -- re-read the clock whenever the list reloads
  const groups = useMemo(() => (data ? groupConnections(data, now) : []), [data, now]);
  const empty = list.isSuccess && groups.length === 0;
  const setupShown = setupChoice ?? (list.isError ? true : (startOpen ?? false));

  const settled = () => {
    qc.removeQueries({ queryKey: qk.helpers(userId) });
    void qc.invalidateQueries({ queryKey: key });
    // The row that held the button may be gone, so keyboard focus goes to the list heading.
    requestAnimationFrame(() => heading.current?.focus());
  };
  const revoke = useMutation({
    mutationFn: (id: string) => revokeGrantAction(id),
    gcTime: 0,
    onSuccess: (_found, id) => {
      // Drop the row right away; the refetch confirms it. A grant that was already gone is gone either way.
      qc.setQueryData<NonNullable<typeof list.data>>(key, (cur) => cur?.filter((g) => g.id !== id));
      toast("App disconnected");
      settled();
    },
    onError: () => toast("Could not disconnect the app. Please try again."),
  });
  const bulk = useMutation({
    mutationFn: async (ids: string[]) => {
      let disconnected = 0;
      let kept = 0;
      let failed = false;
      for (let i = 0; i < ids.length && !failed; i += CHUNK) {
        try {
          const r = await disconnectUnusedAction(ids.slice(i, i + CHUNK));
          disconnected += r.disconnected;
          kept += r.kept;
        } catch (e) {
          // A first chunk that fails is a plain error; a later one leaves earlier work done, so say what happened.
          if (i === 0) throw e;
          failed = true;
        }
      }
      return { disconnected, kept, failed };
    },
    gcTime: 0,
    onSuccess: (r) => {
      const keptText = r.kept > 0 ? `, ${r.kept} kept because ${r.kept === 1 ? "it changed, was" : "they changed, were"} used recently or could not be checked` : "";
      toast(r.failed ? `${r.disconnected} disconnected${keptText}. Some could not be checked, please try again.` : `${r.disconnected} disconnected${keptText}`);
      settled();
    },
    onError: () => { toast("Could not disconnect them. Please try again."); settled(); },
  });
  const busy = revoke.isPending || bulk.isPending;
  const toggle = (k: string) => setOpenRows((cur) => { const n = new Set(cur); if (!n.delete(k)) n.add(k); return n; });
  const total = groups.reduce((n, g) => n + g.connections.length, 0);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div className="cx-bar">
        <h3 ref={heading} tabIndex={-1}>
          Connected apps
          {list.isSuccess && groups.length > 0 && <span className="cx-sub">{plural(groups.length, "app")}, {plural(total, "connection")}</span>}
        </h3>
        {!list.isPending && (
          <button className="btn btn-s btn-sm" aria-expanded={setupShown} aria-controls="mcp-connect-panel" onClick={() => setSetupChoice(!setupShown)}>
            {setupShown ? "Close" : "Connect an app"}
          </button>
        )}
      </div>
      <div id="mcp-connect-panel" hidden={!setupShown}><McpConnect /></div>
      {list.isError ? (
        <p className="set-err">Could not load your apps. Please refresh.</p>
      ) : list.isPending ? (
        <p className="rv-empty">Loading…</p>
      ) : empty ? (
        <p className="rv-empty">No apps connected yet.</p>
      ) : (
        <ul className="cx-list">
          {groups.map((g, i) => (
            <ConnectionRow
              key={g.key}
              id={`mcp-app-${i}`}
              name={g.name}
              logo={g.connections[0].named ? assistantLogo(g.name) : null}
              meta={groupMeta(g, now)}
              access={g.canWrite ? "Can make changes" : "Read only"}
              open={openRows.has(g.key)}
              onToggle={() => toggle(g.key)}
            >
              <GroupBody
                g={g}
                now={now}
                busy={busy}
                onOne={(c) => setOne({ id: c.id, name: g.name, date: day(c.approvedAt) })}
                onUnused={(x) => setUnused({ ids: x.unusedIds, name: x.name })}
              />
            </ConnectionRow>
          ))}
        </ul>
      )}

      <AlertDialog open={!!one} onOpenChange={(o) => { if (!o) setOne(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Disconnect {one?.name}?</AlertDialogTitle>
            <AlertDialogDescription>This stops this app&apos;s access right away, including any other approvals that share the same registration.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => { if (one) revoke.mutate(one.id); setOne(null); }}>Disconnect</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!unused} onOpenChange={(o) => { if (!o) setUnused(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Disconnect {plural(unused?.ids.length ?? 0, "unused connection")}?</AlertDialogTitle>
            <AlertDialogDescription>
              {unused?.ids.length === 1 ? "It has" : "They have"} made no tool calls in 30 days. An app still set up on a computer will have to connect again.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => { if (unused) bulk.mutate(unused.ids); setUnused(null); }}>Disconnect</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
