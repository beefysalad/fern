"use client";

import { useState } from "react";
import { useFernDesktop } from "@/lib/fern/desktop";
import { settingsTabHref } from "@/lib/fern/settings-tabs";
import type { ReturnTo } from "@/server/github";
import type { useGithub } from "../hooks/github";
import { useFern } from "../store";

/** One row: who is connected, and the buttons for it. Shown in Settings and on the import page. */
export function GithubConnection({ github, from }: { github: ReturnType<typeof useGithub>; from: ReturnTo }) {
  const { toast } = useFern();
  const desktop = useFernDesktop();
  const [busy, setBusy] = useState(false);
  const { status } = github;
  if (!status || status.state === "off") return null;

  const connect = async () => {
    setBusy(true);
    const failed = await github.connect(from);
    // Going to GitHub leaves this page; it is only still here when that failed, or after coming back.
    setBusy(false);
    if (failed) toast(failed);
  };
  const disconnect = async () => {
    setBusy(true);
    const done = await github.disconnect();
    setBusy(false);
    toast(done ? "GitHub is disconnected. Your tickets stay in Fern." : "Could not disconnect. Please try again.");
  };
  const word = status.state === "reconnect" ? "Reconnect" : "Connect";

  return (
    <div className="cal-conn">
      <div className="cal-conn-t">
        <b>GitHub</b>
        {status.state === "none" ? <span>Not connected</span>
          : status.state === "reconnect" ? <span className="bad">Needs reconnecting as {status.login}</span>
          : <span>Connected as {status.login}</span>}
      </div>
      {status.state === "connected" ? (
        <a className="btn btn-s btn-sm" href={status.manageUrl} target="_blank" rel="noopener noreferrer">Choose repositories</a>
      ) : desktop.present ? (
        // The app window cannot leave Fern, so this is done in the browser. The window looks again when it is back in front.
        <a className="btn btn-a btn-sm" href={settingsTabHref("connections")} target="_blank" rel="noopener noreferrer">{word} in your browser</a>
      ) : (
        <button type="button" className="btn btn-a btn-sm" disabled={busy} aria-busy={busy} onClick={() => void connect()}>{word}</button>
      )}
      {status.state !== "none" && <button type="button" className="btn btn-s btn-sm" disabled={busy} onClick={() => void disconnect()}>Disconnect</button>}
    </div>
  );
}
