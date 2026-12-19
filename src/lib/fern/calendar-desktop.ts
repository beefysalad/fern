import { settingsTabHref } from "./settings-tabs";

/** Where Google sends the person back to when the connection was started from the desktop app. */
const BASE = settingsTabHref("connections");
export const DESKTOP_CALENDAR_CALLBACK = `${BASE}&calendar=connected&from=desktop`;
export const DESKTOP_CALENDAR_ERROR_CALLBACK = `${BASE}&calendar=error&from=desktop`;

/** What the Connect button does: the normal browser flow, a handoff to the shell once it is ready, or wait until then. */
export function connectAction(desktop: { present: boolean; ready: boolean }): "browser" | "desktop" | "wait" {
  if (!desktop.present) return "browser";
  return desktop.ready ? "desktop" : "wait";
}

/** "Return to Fern" only after a connection that began in the desktop app really worked: the status was just read and is ACTIVE. */
export function returnToFernVisible(
  params: { from: string | null; flag: string | null },
  status: "ACTIVE" | "NOT_CONNECTED" | "NEEDS_RECONNECT",
): boolean {
  return params.from === "desktop" && params.flag === "connected" && status === "ACTIVE";
}

/** Rendering gate: the link stays only while the connection that earned it is still ACTIVE, so Disconnect or a failed sync removes it. */
export function showReturnToFern(
  earned: boolean,
  state: "ACTIVE" | "NOT_CONNECTED" | "NEEDS_RECONNECT",
): boolean {
  return earned && state === "ACTIVE";
}
