"use client";

import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { signOutAndClear, unsavedTextPrint } from "@/components/query-keys";

export function ContinueForm({ intent, canContinue }: { intent: string; canContinue: boolean }) {
  const queryClient = useQueryClient();
  const warnedFor = useRef("");
  const [busy, setBusy] = useState<"continue" | "switch" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const next = `/desktop/calendar?${new URLSearchParams({ intent })}`;

  async function connect() {
    setBusy("continue");
    setError(null);
    try {
      const response = await fetch("/api/desktop/calendar-link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ intent }),
      });
      if (response.status === 401) {
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- A full load of the sign-in page.
        window.location.assign(`/auth?next=${encodeURIComponent(next)}`);
        return;
      }
      const result = (await response.json().catch(() => null)) as { url?: string } | null;
      if (!response.ok || !result?.url) {
        setError("This link expired, was already used, or belongs to a different account. Start again from the Fern app.");
        setBusy(null);
        return;
      }
      window.location.assign(result.url);
    } catch {
      setError("Could not start the connection. Please try again.");
      setBusy(null);
    }
  }

  async function switchAccount() {
    setBusy("switch");
    setError(null);
    try {
      // As in the app's sign-out, warn before clearing unsaved text from this browser.
      const drafts = unsavedTextPrint(localStorage);
      if (drafts && drafts !== warnedFor.current) {
        warnedFor.current = drafts;
        setError("Some page or ticket text was never saved to your account. Open your pages and tickets to check, if they are still there, or switch accounts again to discard it.");
        setBusy(null);
        return;
      }
      await signOutAndClear(queryClient);
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- Full reload clears the signed-in account's in-memory state.
      window.location.assign(`/auth?next=${encodeURIComponent(next)}`);
    } catch {
      setError("Could not sign you out. Please try again.");
      setBusy(null);
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {error && <p role="alert" style={{ margin: 0, color: "var(--bad)" }}>{error}</p>}
      {canContinue && (
        <button type="button" className="btn btn-p" disabled={busy !== null} onClick={() => void connect()} style={{ justifyContent: "center", height: 44 }}>
          {busy === "continue" ? "Opening Google…" : "Continue to Google"}
        </button>
      )}
      <button type="button" className="btn btn-s" disabled={busy !== null} onClick={() => void switchAccount()} style={{ justifyContent: "center", height: 44 }}>
        {busy === "switch" ? "Signing out…" : "Not you? Switch account"}
      </button>
    </div>
  );
}
