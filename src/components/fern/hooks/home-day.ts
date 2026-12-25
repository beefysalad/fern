"use client";

import { useQuery } from "@tanstack/react-query";
import { dueSoon, finished, keptThisWeek, lightAt, PLAIN_DAY, plantsFor, todaysTasks, type Day } from "../app/virtual-home/day";
import { useFern } from "../store";
import { useAccountDay } from "./account";
import { useDoingTickets } from "./doing-tickets";
import { useEarned } from "./earned";
import { useHabits } from "./habits";
import { useMoney } from "./money";
import { useTodayTickets } from "./today-tickets";
import { vaultQueryOptions } from "./vault";

/** Your day as the home shows it. A page that is switched off is not read, and leaves its part of the home as it always looked. */
export function useHomeDay(): Day {
  const { userId, now, preferences } = useAccountDay();
  const { s } = useFern();
  const on = (page: string) => !!preferences.data && !preferences.data.hiddenPages.includes(page as never);
  const habits = useHabits(on("habits")), money = useMoney(on("money")), doing = useDoingTickets(on("projects"));
  const { tickets } = useTodayTickets(on("projects"));
  const { data: earned } = useEarned(on("habits") || on("projects"));
  const vault = useQuery({ ...vaultQueryOptions(userId), enabled: !!userId && on("vault") });
  return {
    light: now ? lightAt(now.minutes) : PLAIN_DAY.light,
    plants: on("habits") ? plantsFor(keptThisWeek(habits.habits)) : PLAIN_DAY.plants,
    board: on("tasks") || on("projects") ? [...tickets.map(() => false), ...(on("tasks") ? todaysTasks(s.tasks).map((t) => t.done) : [])] : null,
    ticket: on("projects") && !!doing.data?.length,
    mail: on("money") && dueSoon(money.money.bills).length > 0,
    cups: on("habits") ? earned?.cups.length ?? 0 : 0,
    epics: on("projects") ? earned?.epics.length ?? 0 : 0,
    books: on("vault") && vault.data ? finished(vault.data).length : null,
  };
}
