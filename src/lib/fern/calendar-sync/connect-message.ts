import type { CalendarStatus } from "@/server/calendar-sync-runner";

/** What to tell the person once Google sent them back and the first sync ran: only "connected" when it really is. */
export function connectMessage(s: CalendarStatus): string {
  if (s.status === "NEEDS_RECONNECT") return "Google Calendar needs reconnecting. Use Reconnect below.";
  if (s.status !== "ACTIVE") return "Google Calendar did not connect. Please try again.";
  if (s.lastError) return "Google Calendar connected, but the first sync had a problem. It will retry; see below.";
  return "Google Calendar connected";
}
