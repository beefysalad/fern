"use client";

import { useId, useState, type CSSProperties, type ReactNode } from "react";
import { MCP_AREAS, type McpArea } from "@/lib/fern/api-token-shape";
import { allowConsentAction, denyConsentAction, type ConsentResult } from "@/app/actions/oauth-consent";

const AREAS: Record<McpArea, { label: string; hint: string }> = {
  sleep: { label: "Sleep", hint: "Your sleep log and sleep settings" },
  money: { label: "Money", hint: "Spending, bills and subscriptions" },
  vault: { label: "Vault", hint: "Saved links, movies and series" },
  pages: { label: "Pages", hint: "Your pages and what is in them" },
  projects: { label: "Projects", hint: "Your projects, tickets and their notes" },
};

const muted: CSSProperties = { color: "var(--text-2)", fontSize: 13.5, lineHeight: 1.5, margin: 0 };
const sectionTitle: CSSProperties = { fontSize: 12, fontWeight: 600, letterSpacing: ".04em", textTransform: "uppercase", color: "var(--text-3)", margin: 0 };
const panel: CSSProperties = { display: "flex", flexDirection: "column", border: "1px solid var(--line)", borderRadius: 14, overflow: "hidden" };

/** The centred card the consent page and its error states share. */
export function ConsentCard({ children }: { children: ReactNode }) {
  return (
    <div
      style={{ width: "100%", maxWidth: 460, display: "flex", flexDirection: "column", gap: 22, background: "var(--bg)", border: "1px solid var(--line)", borderRadius: 22, boxShadow: "var(--shadow)", padding: "28px 24px" }}
    >
      {children}
    </div>
  );
}

function SwitchRow({ label, hint, on, disabled, onChange, first }: { label: string; hint: string; on: boolean; disabled?: boolean; onChange: () => void; first?: boolean }) {
  const id = useId();
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 14, padding: "12px 14px", borderTop: first ? "none" : "1px solid var(--line)", opacity: disabled ? 0.7 : 1 }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 2, flex: 1, minWidth: 0 }}>
        <span id={`${id}-l`} style={{ fontSize: 14.5, fontWeight: 500 }}>{label}</span>
        <span id={`${id}-h`} style={{ ...muted, fontSize: 13 }}>{hint}</span>
      </div>
      <button
        type="button"
        className={"rm-sw" + (on ? " on" : "")}
        role="switch"
        aria-checked={on}
        aria-labelledby={`${id}-l`}
        aria-describedby={`${id}-h`}
        disabled={disabled}
        onClick={onChange}
      >
        <i />
      </button>
    </div>
  );
}

export type OAuthConsentProps = {
  clientName: string;
  redirectHost: string;
  email: string;
  /** What the app asked for: only these can be switched on. */
  requested: { canWrite: boolean; areas: McpArea[] };
  /** The provider's signed request, sent back unchanged with Allow or Cancel. */
  oauthQuery: string;
};

export function OAuthConsent({ clientName, redirectHost, email, requested, oauthQuery }: OAuthConsentProps) {
  const [canWrite, setCanWrite] = useState(false);
  const [areas, setAreas] = useState<McpArea[]>(requested.areas);
  const [busy, setBusy] = useState<"allow" | "cancel" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const toggleArea = (a: McpArea) => setAreas((cur) => (cur.includes(a) ? cur.filter((x) => x !== a) : [...cur, a]));

  const finish = async (which: "allow" | "cancel", run: () => Promise<ConsentResult>) => {
    setBusy(which);
    setError(null);
    try {
      const result = await run();
      if ("url" in result) {
        window.location.assign(result.url);
        return;
      }
      setError(result.error);
    } catch {
      setError("Could not reach Fern. Check your connection and try again.");
    }
    setBusy(null);
  };

  return (
    <ConsentCard>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <p style={{ ...sectionTitle, color: "var(--accent)" }}>Connect an app</p>
        <h1 style={{ fontSize: 26, lineHeight: 1.2, letterSpacing: "-.03em", margin: 0, overflowWrap: "anywhere" }}>
          {clientName} wants to use your Fern
        </h1>
        <p style={muted}>
          Signed in as <b style={{ color: "var(--text)", fontWeight: 500 }}>{email}</b>. After you choose, you go back to{" "}
          <code style={{ fontFamily: "var(--mono)", fontSize: 12.5, background: "var(--bg-soft)", border: "1px solid var(--line)", borderRadius: 6, padding: "1px 6px", color: "var(--text)", overflowWrap: "anywhere" }}>{redirectHost}</code>.
        </p>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <p style={sectionTitle}>Access</p>
        <div style={panel}>
          <SwitchRow
            first
            label="Allow changes"
            hint={requested.canWrite ? (canWrite ? "It can read and also add or edit things." : "Off: it can only read.") : "This app only asked to read."}
            on={canWrite}
            disabled={!requested.canWrite}
            onChange={() => setCanWrite((v) => !v)}
          />
        </div>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <p style={sectionTitle}>Areas</p>
        <div role="group" aria-label="Areas" style={panel}>
          {MCP_AREAS.map((a, i) => {
            const asked = requested.areas.includes(a);
            return (
              <SwitchRow
                key={a}
                first={i === 0}
                label={AREAS[a].label}
                hint={asked ? AREAS[a].hint : "Not requested by this app"}
                on={asked && areas.includes(a)}
                disabled={!asked}
                onChange={() => toggleArea(a)}
              />
            );
          })}
        </div>
        <p style={muted}>Tasks, habits, calendar and flow are always included.</p>
      </div>

      <p style={{ ...muted, fontSize: 13, background: "var(--bg-soft)", borderRadius: 12, padding: "10px 12px" }}>
        Only allow this if you just started connecting {clientName}. Fern cannot check an app&apos;s name. You can disconnect it later in Settings, under Connections.
      </p>

      {error && (
        <p role="alert" style={{ ...muted, color: "var(--bad)" }}>
          {error}
        </p>
      )}

      <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
        <button
          type="button"
          className="btn btn-s"
          style={{ flex: "1 1 140px", justifyContent: "center", height: 44 }}
          disabled={busy !== null}
          onClick={() => void finish("cancel", () => denyConsentAction({ oauthQuery }))}
        >
          {busy === "cancel" ? "Cancelling…" : "Cancel"}
        </button>
        <button
          type="button"
          className="btn btn-p"
          style={{ flex: "1 1 140px", justifyContent: "center", height: 44 }}
          disabled={busy !== null}
          onClick={() => void finish("allow", () => allowConsentAction({ oauthQuery, canWrite: requested.canWrite && canWrite, areas: areas.filter((a) => requested.areas.includes(a)) }))}
        >
          {busy === "allow" ? "Allowing…" : "Allow"}
        </button>
      </div>
    </ConsentCard>
  );
}
