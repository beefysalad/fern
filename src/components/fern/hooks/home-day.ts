"use client";

import { dueSoon, keptThisWeek, lightAt, PLAIN_DAY, plantsFor, todaysTasks, type Day } from "../app/virtual-home/day";
import { useFern } from "../store";
import { useAccountDay } from "./account";
import { useDoingTickets } from "./doing-tickets";
import { useHabits } from "./habits";
import { useMoney } from "./money";
import { useTodayTickets } from "./today-tickets";

/** Your day as the home shows it. A page that is switched off is not read, and leaves its part of the home as it always looked. */
export function useHomeDay(): Day {
  const { now, preferences } = useAccountDay();
  const { s } = useFern();
  const on = (page: string) => !!preferences.data && !preferences.data.hiddenPages.includes(page as never);
  const habits = useHabits(on("habits")), money = useMoney(on("money")), doing = useDoingTickets(on("projects"));
  const { tickets } = useTodayTickets(on("projects"));
  return {
    light: now ? lightAt(now.minutes) : PLAIN_DAY.light,
    plants: on("habits") ? plantsFor(keptThisWeek(habits.habits)) : PLAIN_DAY.plants,
    board: on("tasks") || on("projects") ? [...tickets.map(() => false), ...(on("tasks") ? todaysTasks(s.tasks).map((t) => t.done) : [])] : null,
    ticket: on("projects") && !!doing.data?.length,
    mail: on("money") && dueSoon(money.money.bills).length > 0,
  };
}
