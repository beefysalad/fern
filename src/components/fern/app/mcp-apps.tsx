"use client";

import { useState, useSyncExternalStore } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { fetchGrantsAction, revokeGrantAction } from "@/app/actions/oauth-grants";
import type { McpArea } from "@/lib/fern/api-token";
import { CODEX_LOGIN_COMMAND, mcpOAuthCommand } from "@/lib/fern/mcp-command";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { AssistantPicker } from "../assistant-picker";
import { useAccountDay } from "../hooks/account";
import { useAssistant } from "../hooks/assistant";
import { useFern } from "../store";
import { qk } from "../../query-keys";

const AREA_LABEL: Record<McpArea, string> = { sleep: "Sleep", money: "Money", vault: "Vault", pages: "Pages" };

const when = (d: Date | string) =>
  new Date(d).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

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

/** Apps the user connected over OAuth, each with a Revoke button. */
export function McpApps() {
  const { toast } = useFern();
  const qc = useQueryClient();
  const { userId } = useAccountDay();
  const key = qk.grants(userId);
  const list = useQuery({ queryKey: key, queryFn: fetchGrantsAction, enabled: !!userId });
  const [confirming, setConfirming] = useState<{ id: string; name: string } | null>(null);

  const revoke = useMutation({
    mutationFn: (id: string) => revokeGrantAction(id),
    gcTime: 0,
    onSuccess: (_found, id) => {
      // Drop the row right away; the refetch confirms it. A grant that was already gone is gone either way.
      qc.setQueryData<NonNullable<typeof list.data>>(key, (cur) => cur?.filter((g) => g.id !== id));
      toast("App disconnected");
      void qc.invalidateQueries({ queryKey: key });
    },
    onError: () => toast("Could not disconnect the app. Please try again."),
  });

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <b style={{ fontSize: 14 }}>Connected apps</b>
      {list.isError ? (
        <p className="set-err">Could not load your apps. Please refresh.</p>
      ) : list.isPending ? (
        <p className="rv-empty">Loading…</p>
      ) : list.data.length === 0 ? (
        <p className="rv-empty">No apps connected yet. Connect Claude Code or Codex above.</p>
      ) : (
        <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 10 }}>
          {list.data.map((g) => (
            <li key={g.id} className="cal-conn">
              <div className="cal-conn-t" style={{ minWidth: 0 }}>
                <b>{g.clientName}</b>
                <span>{g.canWrite ? "Read and write" : "Read only"}</span>
                <span>{g.areas.length ? g.areas.map((a) => AREA_LABEL[a]).join(", ") : "No areas"}</span>
                <span>{g.lastUsedAt ? `Last used ${when(g.lastUsedAt)}` : "Never used"}</span>
                <span>Connected {when(g.createdAt)}</span>
              </div>
              <button className="btn btn-s btn-sm" disabled={revoke.isPending} onClick={() => setConfirming({ id: g.id, name: g.clientName })}>
                Revoke
              </button>
            </li>
          ))}
        </ul>
      )}

      <AlertDialog open={!!confirming} onOpenChange={(o) => { if (!o) setConfirming(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Disconnect {confirming?.name}?</AlertDialogTitle>
            <AlertDialogDescription>It stops working right away.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => { if (confirming) revoke.mutate(confirming.id); setConfirming(null); }}>Revoke</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
