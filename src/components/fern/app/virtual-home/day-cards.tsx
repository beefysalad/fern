"use client";

import Link from "next/link";
import { refOf, type TicketCard } from "@/lib/fern/tickets";
import { usd } from "@/lib/fern/utils";
import { useDoingTickets } from "../../hooks/doing-tickets";
import { useHabits } from "../../hooks/habits";
import { useMoney } from "../../hooks/money";
import { useTodayTickets } from "../../hooks/today-tickets";
import { useFern } from "../../store";
import { Card, SwitchedOff, useHidden, type CardProps } from "./cards";
import { dueSoon, keptThisWeek, plantsFor, todaysTasks, whenDue } from "./day";

const again = (what: string, retry: () => unknown) => <p role="alert">Could not read your {what}. <button type="button" className="vh-again" onClick={() => void retry()}>Try again</button></p>;

/** The whiteboard: what is on Today, and what is in Doing. */
export function BoardCard(card: CardProps) {
  const { ready, hidden } = useHidden();
  const noTasks = hidden("tasks"), noProjects = hidden("projects");
  const { s } = useFern(), tasks = noTasks ? [] : todaysTasks(s.tasks);
  const { tickets } = useTodayTickets(ready && !noProjects), doing = useDoingTickets(ready && !noProjects);
  if (!ready) return <Card title="Whiteboard" {...card}><p>One moment…</p></Card>;
  if (noTasks && noProjects) return <Card title="Whiteboard" {...card}><SwitchedOff page="All tasks" /></Card>;
  const all = tickets.length + tasks.length;
  const ticket = (t: TicketCard) => <li key={t.id}><Link href={`/projects/${t.key}/${t.number}`}>{refOf(t)}</Link> {t.title}</li>;
  return (
    <Card title="Whiteboard" {...card}>
      {!all ? <p>Nothing on your list for today.</p> : (
        <>
          <p>Today, {tasks.filter((t) => t.done).length} of {all} done.</p>
          <ul className="vh-list vh-tasks" aria-label="Today's tasks and tickets">
            {tickets.map(ticket)}
            {tasks.map((t) => <li key={t.id} className={t.done ? "done" : ""}>{t.title}{t.done && <span className="sr-only"> (done)</span>}</li>)}
          </ul>
        </>
      )}
      {!noProjects && (doing.isError ? again("tickets", doing.refetch) : !!doing.data?.length && (
        <>
          <p>The purple note is what is in Doing.</p>
          <ul className="vh-list vh-tasks" aria-label="Tickets in Doing">{doing.data.map(ticket)}</ul>
        </>
      ))}
      <p><Link href="/today">Open Today</Link></p>
    </Card>
  );
}

/** The hallway table: bills that are due soon or late. */
export function TableCard(card: CardProps) {
  const { ready, hidden } = useHidden();
  const off = hidden("money"), { money, isError, isPending, data, refetch } = useMoney(ready && !off);
  const bills = dueSoon(money.bills);
  return (
    <Card title="Hallway table" {...card}>
      {off ? <SwitchedOff page="Money" /> : isError && !data ? again("bills", refetch) : !ready || isPending ? <p>One moment…</p> : !bills.length ? (
        <p>No letters. An envelope lies here when a bill is due within 3 days.</p>
      ) : (
        <>
          <ul className="vh-list vh-tasks" aria-label="Bills due soon">
            {bills.map((b) => <li key={b.id}>{b.name}<small>{whenDue(b.due)} · {usd(b.amt)}</small></li>)}
          </ul>
          <p>The envelope goes away once you mark it paid in <Link href="/money">Money</Link>.</p>
        </>
      )}
    </Card>
  );
}

const MOOD = { bloom: "Your plants are blooming.", usual: "Your plants are doing fine.", dry: "Your plants are thirsty." };
/** Any plant: how your habits went this week. */
export function PlantsCard(card: CardProps) {
  const { ready, hidden } = useHidden();
  const off = hidden("habits"), { habits, isError, isPending, data, refetch } = useHabits(ready && !off);
  const week = keptThisWeek(habits), mood = plantsFor(week);
  return (
    <Card title="Plants" {...card}>
      {off ? <SwitchedOff page="Habits" /> : isError && !data ? again("habits", refetch) : !ready || isPending ? <p>One moment…</p> : (
        <>
          <p className="vh-what">{MOOD[mood]}</p>
          <p>{week.of ? `You kept ${week.kept} of ${week.of} habits in the last 7 days.` : "They follow your habits, and there is nothing to go by yet."}</p>
          {mood === "dry" && <p>They never die. Keep a few habits and they turn green again.</p>}
          <p><Link href="/habits">Open Habits</Link></p>
        </>
      )}
    </Card>
  );
}
