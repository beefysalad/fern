"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createTokenAction, listTokensAction, revokeTokenAction, tokenActivityAction } from "@/app/actions/api-tokens";
import { MCP_AREAS, type McpArea } from "@/lib/fern/api-token-shape";
import { mcpCommand } from "@/lib/fern/mcp-command";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Choice } from "../fields";
import { createTokenMutationOptions } from "./mcp-token-mutation";
import { useAccountDay } from "../hooks/account";
import { useFern } from "../store";
import { qk } from "../../query-keys";

const AREA_LABEL: Record<McpArea, string> = { sleep: "Sleep", money: "Money", vault: "Vault", pages: "Pages" };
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

/** The "Connect an assistant" section: make, list and revoke API tokens for the MCP server. */
export function McpTokens() {
  const { toast } = useFern();
  const qc = useQueryClient();
  const { userId } = useAccountDay();
  const key = qk.tokens(userId);
  const list = useQuery({ queryKey: key, queryFn: listTokensAction, enabled: !!userId });

  const [name, setName] = useState("");
  const [readOnly, setReadOnly] = useState(false);
  const [areas, setAreas] = useState<McpArea[]>([...MCP_AREAS]);
  const [expiry, setExpiry] = useState<"30" | "90" | "never">("never");
  // The plain token lives only here, in this component's state. It is never put in the query cache.
  const [made, setMade] = useState<{ name: string; token: string } | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  const [confirming, setConfirming] = useState<{ id: string; name: string } | null>(null);

  const create = useMutation({
    ...createTokenMutationOptions(() =>
      createTokenAction({ name, canWrite: !readOnly, areas, expiresInDays: expiry === "never" ? null : expiry === "30" ? 30 : 90 }),
    ),
    onSuccess: (r) => {
      setMade({ name: name.trim(), token: r.token });
      queueMicrotask(() => create.reset()); // the plain token now lives only in component state
      setName("");
      void qc.invalidateQueries({ queryKey: key });
    },
    onError: () => toast("Could not create the token. Check the name and try again."),
  });
  const revoke = useMutation({
    mutationFn: (id: string) => revokeTokenAction(id),
    onSuccess: () => { toast("Token revoked"); void qc.invalidateQueries({ queryKey: key }); },
    onError: () => toast("Could not revoke the token. Please try again."),
  });

  const copy = (text: string) => {
    const fail = () => toast("Could not copy. Select the text and copy it.");
    if (!navigator.clipboard) return fail();
    return navigator.clipboard.writeText(text).then(() => toast("Copied"), fail);
  };
  const toggleArea = (a: McpArea) => setAreas((cur) => MCP_AREAS.filter((x) => (x === a ? !cur.includes(a) : cur.includes(x))));

  const tokens = (list.data ?? []).filter((t) => !t.revokedAt);
  const hidden = (list.data?.length ?? 0) - tokens.length;
  const line = made ? mcpCommand(window.location.origin, made.token) : "";

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      {made && (
        <div className="rv-set" role="status" aria-label="New token">
          <h3>Token for {made.name}</h3>
          <p>Copy it now. It will not be shown again.</p>
          <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 8 }}>
            <code style={{ overflowWrap: "anywhere", flex: 1 }} data-testid="new-token">{made.token}</code>
            <button className="btn btn-s btn-sm" onClick={() => void copy(made.token)}>Copy token</button>
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <code style={{ overflowWrap: "anywhere", flex: 1 }} data-testid="new-command">{line}</code>
            <button className="btn btn-s btn-sm" onClick={() => void copy(line)}>Copy command</button>
          </div>
          <div style={{ marginTop: 12 }}>
            <button className="btn btn-a btn-sm" onClick={() => { setMade(null); create.reset(); }}>Done</button>
          </div>
        </div>
      )}

      {list.isError ? (
        <p className="set-err">Could not load your tokens. Please refresh.</p>
      ) : list.isPending ? (
        <p className="rv-empty">Loading…</p>
      ) : tokens.length === 0 ? (
        <p className="rv-empty">No tokens yet. A token lets an assistant like Claude Code reach your Fern over MCP.</p>
      ) : (
        <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 10 }}>
          {tokens.map((t) => {
            const expired = !!t.expiresAt && new Date(t.expiresAt) <= new Date();
            return (
              <li key={t.id} className="cal-conn" style={{ flexWrap: "wrap" }}>
                <div className="cal-conn-t" style={{ minWidth: 0 }}>
                  <b>{t.name}</b>
                  <span><code>{t.prefix}…</code> · {t.canWrite ? "Read and write" : "Read-only"}</span>
                  <span>{t.areas.length ? t.areas.map((a) => AREA_LABEL[a]).join(", ") : "No areas"}</span>
                  <span>
                    {t.lastUsedAt ? `Last used ${when(t.lastUsedAt)}` : "Never used"} · {t.expiresAt ? `${expired ? "Expired" : "Expires"} ${when(t.expiresAt)}` : "Never expires"}
                  </span>
                </div>
                <button className="btn btn-s btn-sm" aria-expanded={open === t.id} onClick={() => setOpen(open === t.id ? null : t.id)}>Recent activity</button>
                <button
                  className="btn btn-s btn-sm"
                  disabled={revoke.isPending}
                  onClick={() => setConfirming({ id: t.id, name: t.name })}
                >
                  Revoke
                </button>
                {open === t.id && <div style={{ flexBasis: "100%" }}><Activity id={t.id} userId={userId} /></div>}
              </li>
            );
          })}
        </ul>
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

      <form
        onSubmit={(e) => { e.preventDefault(); if (name.trim() && !create.isPending) create.mutate(); }}
        style={{ display: "flex", flexDirection: "column", gap: 12, maxWidth: 420 }}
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
