"use client";

import { useEffect, useRef, useState } from "react";
import { connectCalendarAction, disconnectCalendarAction, getCalendarStatusAction, syncNowAction } from "@/app/actions/calendar-sync";
import { authClient } from "@/lib/auth-client";
import { connectAction, returnToFernVisible, showReturnToFern } from "@/lib/fern/calendar-desktop";
import { connectMessage } from "@/lib/fern/calendar-sync/connect-message";
import { GOOGLE_CALENDAR_SCOPE } from "@/lib/fern/calendar-sync/constants";
import { desktopUrl, getFernDesktop, useFernDesktop } from "@/lib/fern/desktop";
import { settingsTabHref } from "@/lib/fern/settings-tabs";
import type { CalendarStatus } from "@/server/calendar-sync-runner";
import { Icon } from "./icon";
import { useFern } from "./store";

const SYNC_EVERY_MS = 5 * 60_000;
// Google sends the person back here. It must name the Connections tab: this component only renders there, and
// on any other tab the return would never be seen and the connection never finished.
const RETURN_TO = settingsTabHref("connections");

/** Keeps connected calendars in step while the app is open: once on load, then every few minutes while the tab is visible. */
export function CalendarAutoSync() {
  const { requestRefresh } = useFern();
  useEffect(() => {
    const run = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const r = await syncNowAction();
        if (r.changed) requestRefresh();
      } catch {
        // a failed sync is shown in Settings; never interrupt the page
      }
    };
    void run();
    const t = setInterval(run, SYNC_EVERY_MS);
    return () => clearInterval(t);
  }, [requestRefresh]);
  return null;
}

function ago(iso: string | null): string {
  if (!iso) return "not synced yet";
  const min = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  return new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

/** The "Calendars" section of Settings: connect, sync now and disconnect Google Calendar. */
export function CalendarSettings() {
  const { toast, requestRefresh } = useFern();
  const [status, setStatus] = useState<CalendarStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [returnToFern, setReturnToFern] = useState(false);
  const [waitingForBrowser, setWaitingForBrowser] = useState(false);
  const returned = useRef(false);
  const desktop = useFernDesktop();

  // In the desktop app the connection is finished in the browser, so look again whenever the app window comes back into focus.
  useEffect(() => {
    if (!desktop.present) return;
    const onFocus = () => {
      getCalendarStatusAction().then((s) => {
        setStatus(s[0]);
        if (s[0].status === "ACTIVE") setWaitingForBrowser(false);
        requestRefresh();
      }).catch(() => {});
    };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [desktop.present, requestRefresh]);

  useEffect(() => {
    if (returned.current) return;
    returned.current = true;
    const params = new URLSearchParams(window.location.search);
    const flag = params.get("calendar");
    const reason = params.get("error");
    const from = params.get("from");
    if (flag) window.history.replaceState(null, "", RETURN_TO); // drop the flag, stay on this tab
    /* eslint-disable react-hooks/set-state-in-effect -- load the saved status, or finish connecting when Google sends the person back */
    if (flag === "connected") {
      setBusy(true);
      connectCalendarAction()
        .then((r) => {
          setStatus(r.status[0]);
          toast(connectMessage(r.status[0]));
          // Only after a connection that began in the desktop app and is confirmed active by this fresh read.
          setReturnToFern(returnToFernVisible({ from, flag }, r.status[0].status));
          requestRefresh();
        })
        .catch(() => {
          toast("Could not connect Google Calendar. Please try again.");
          // Load the real status so the buttons come back (Connect stays disabled until a status is known).
          getCalendarStatusAction().then((s) => setStatus(s[0])).catch(() => {});
        })
        .finally(() => setBusy(false));
      return;
    }
    if (flag === "error") toast(`Google did not connect${reason ? ` (${reason.slice(0, 60)})` : ""}. Please try again.`);
    /* eslint-enable react-hooks/set-state-in-effect */
    getCalendarStatusAction().then((s) => setStatus(s[0])).catch(() => {});
  }, [requestRefresh, toast]);

  const connect = async () => {
    // Decide from the live shell marker, not render state, which can lag behind during hydration.
    const shell = getFernDesktop();
    const action = connectAction({ present: shell !== null, ready: shell !== null && shell.ready && !!shell.token });
    if (action === "wait") return;
    if (action === "desktop" && shell) {
      // Google refuses embedded webviews: the shell opens the browser, which finishes the connection.
      setBusy(true);
      try {
        const response = await fetch("/api/desktop/calendar-intent", { method: "POST" });
        const { intent } = (await response.json().catch(() => ({}))) as { intent?: string };
        if (!response.ok || !intent) throw new Error("no intent");
        setWaitingForBrowser(true);
        window.location.assign(desktopUrl("/desktop/connect-calendar", { intent }, shell));
      } catch {
        toast("Could not start the Google connection. Please try again.");
      }
      setBusy(false);
      return;
    }
    setBusy(true);
    // A network failure throws instead of returning an error; either way the buttons must come back.
    const { error } = await authClient.linkSocial({
      provider: "google",
      scopes: [GOOGLE_CALENDAR_SCOPE],
      additionalParams: { access_type: "offline", prompt: "consent" },
      callbackURL: `${RETURN_TO}&calendar=connected`,
      errorCallbackURL: `${RETURN_TO}&calendar=error`,
    }).catch((e: unknown) => ({ error: e }));
    if (error) {
      setBusy(false);
      toast("Could not start the Google connection. Please try again.");
    }
  };
  const syncNow = () => {
    setBusy(true);
    syncNowAction()
      .then((r) => {
        setStatus(r.status[0]);
        toast(r.status[0].lastError ? "Sync had a problem" : r.changed ? "Calendar updated" : "Already up to date");
        if (r.changed) requestRefresh();
      })
      .catch(() => toast("Could not sync. Please try again."))
      .finally(() => setBusy(false));
  };
  const disconnect = () => {
    setBusy(true);
    disconnectCalendarAction()
      .then(() => {
        setStatus((s) => (s ? { ...s, status: "NOT_CONNECTED", lastError: null } : s));
        toast("Disconnected. Your events stay in Fern.");
        requestRefresh();
      })
      .catch(() => toast("Could not disconnect. Please try again."))
      .finally(() => setBusy(false));
  };

  const state = status?.status ?? "NOT_CONNECTED";
  return (
    <div className="cal-conn">
      <div className="cal-conn-t">
        <b>Google Calendar</b>
        {state === "NOT_CONNECTED" && <span>Not connected</span>}
        {state === "ACTIVE" && <span>Connected · synced {ago(status?.lastSyncedAt ?? null)}</span>}
        {state === "NEEDS_RECONNECT" && <span className="bad">Needs reconnecting</span>}
        {status?.lastError && <span className="bad">{status.lastError}</span>}
      </div>
      {waitingForBrowser && state !== "ACTIVE" && <span>Finish connecting in your browser, then come back.</span>}
      {showReturnToFern(returnToFern, state) && (
        <a className="btn btn-a btn-sm" href="fern://calendar">
          Return to Fern
        </a>
      )}
      {state === "ACTIVE" && (
        <>
          <button className="btn btn-s btn-sm" disabled={busy} onClick={syncNow}>
            <Icon n="repeat" />
            Sync now
          </button>
          {status?.lastError && (
            <button className="btn btn-s btn-sm" disabled={busy || (desktop.present && !desktop.ready)} onClick={connect}>
              Reconnect
            </button>
          )}
          <button className="btn btn-s btn-sm" disabled={busy} onClick={disconnect}>
            Disconnect
          </button>
        </>
      )}
      {state === "NEEDS_RECONNECT" && (
        <>
          <button className="btn btn-a btn-sm" disabled={busy || (desktop.present && !desktop.ready)} onClick={connect}>
            Reconnect
          </button>
          <button className="btn btn-s btn-sm" disabled={busy} onClick={disconnect}>
            Disconnect
          </button>
        </>
      )}
      {state === "NOT_CONNECTED" && (
        <button className="btn btn-a btn-sm" disabled={busy || !status || (desktop.present && !desktop.ready)} onClick={connect}>
          Connect
        </button>
      )}
    </div>
  );
}
