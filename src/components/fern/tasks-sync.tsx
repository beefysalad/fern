"use client";

import { useEffect } from "react";
import type { ListName, Task } from "@/lib/fern/types";
import { useFern } from "./store";

type Props = { tasks: Task[]; today: string; listIds: Partial<Record<ListName, string>> };

/** Puts this account's saved tasks into the page's state. Mounted only inside the signed-in app layout. */
export function TasksSync({ tasks, today, listIds }: Props) {
  const { loadTasks } = useFern();
  useEffect(() => {
    loadTasks(tasks, { today, listIds });
  }, [tasks, today, listIds, loadTasks]);
  return null;
}
