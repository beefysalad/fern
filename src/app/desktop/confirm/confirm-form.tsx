"use client";

import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { signOutAndClear, unsavedTextPrint } from "@/components/query-keys";
import { confirmDesktopSignIn } from "./actions";

export function ConfirmForm({ expectedUserId, challenge, state }: { expectedUserId: string; challenge: string; state: string }) {
  const queryClient = useQueryClient();
  const warnedFor = useRef("");
  const [busy, setBusy] = useState<"confirm" | "switch" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [url, setUrl] = useState<string | null>(null);

  async function confirm() {
    setBusy("confirm");
    setError(null);
    try {
      const result = await confirmDesktopSignIn({ expectedUserId, challenge, state });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setUrl(result.url);
      window.location.assign(result.url);
    } catch {
      setError("Could not finish signing in. Please try again.");
    } finally {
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
      const next = `/desktop/confirm?${new URLSearchParams({ c: challenge, s: state })}`;
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- Full reload clears the signed-in account's in-memory state.
      window.location.assign(`/auth?next=${encodeURIComponent(next)}`);
    } catch {
      setError("Could not sign you out. Please try again.");
      setBusy(null);
    }
  }

  return (
    <form action={confirm} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {error && <p role="alert" style={{ margin: 0, color: "var(--bad)" }}>{error}</p>}
      {url ? (
        <>
          <p style={{ margin: 0, color: "var(--text-2)" }}>If Fern didn&apos;t open automatically, use the button below.</p>
          <a href={url} className="btn btn-p" style={{ justifyContent: "center", height: 44 }}>Open Fern</a>
        </>
      ) : (
        <>
          <button type="submit" className="btn btn-p" disabled={busy !== null} style={{ justifyContent: "center", height: 44 }}>
            {busy === "confirm" ? "Confirming…" : "Confirm"}
          </button>
          <button type="button" className="btn btn-s" disabled={busy !== null} onClick={() => void switchAccount()} style={{ justifyContent: "center", height: 44 }}>
            {busy === "switch" ? "Signing out…" : "Not you? Switch account"}
          </button>
        </>
      )}
    </form>
  );
}
