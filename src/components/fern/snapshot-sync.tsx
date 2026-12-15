"use client";

import { useEffect } from "react";
import type { CalEvent, ListName, Task } from "@/lib/fern/types";
import { useFern } from "./store";

type Props = { tasks: Task[]; events: CalEvent[]; today: string; timeZone: string; listIds: Partial<Record<ListName, string>> };

/** Puts this account's saved tasks and calendar events into the page's state as one snapshot. Mounted only inside the signed-in app layout. */
export function SnapshotSync({ tasks, events, today, timeZone, listIds }: Props) {
  const { loadSnapshot } = useFern();
  useEffect(() => {
    loadSnapshot({ tasks, events, ctx: { today, timeZone, listIds } });
  }, [tasks, events, today, timeZone, listIds, loadSnapshot]);
  return null;
}
