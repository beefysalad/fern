"use client";

import { useEffect } from "react";
import type { CalEvent } from "@/lib/fern/types";
import { useFern } from "./store";

/** Puts this account's saved calendar events into the page's state. Mounted only inside the signed-in app layout. */
export function EventsSync({ events }: { events: CalEvent[] }) {
  const { loadEvents } = useFern();
  useEffect(() => {
    loadEvents(events);
  }, [events, loadEvents]);
  return null;
}
