"use client";

import Link from "next/link";
import { useEffect, useRef, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchDoingTickets } from "@/app/actions/tickets";
import { qk } from "@/components/query-keys";
import { clockLabel } from "@/lib/fern/flow";
import { isBedtime } from "@/lib/fern/sleep";
import { flowLabelOf, refOf } from "@/lib/fern/tickets";
import { useAccountDay } from "../../hooks/account";
import { useFlowTimer } from "../../hooks/flow";
import { readBetweenWrites } from "../../hooks/project-writes";
import { useSleep } from "../../hooks/sleep";
import { Icon } from "../../icon";

/** What opens over the rooms when you use something. Opening it never saves anything. */
export function Card({ title, onClose, onStep, children }: { title: string; onClose: () => void; onStep: () => void; children: ReactNode }) {
  const box = useRef<HTMLElement>(null);
  useEffect(() => box.current?.focus({ preventScroll: true }), []);
  return (
    <section
      ref={box}
      className="vh-card"
      tabIndex={-1}
      aria-label={title}
      onKeyDown={(e) => {
        if (e.key === "Escape") onClose();
        // Holding a walking key walks on: the room hears it from the next repeat.
        else if (/^[wasd]$/i.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) onStep();
      }}
    >
      <header>
        <h2>{title}</h2>
        <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}><Icon n="x" /></button>
      </header>
      {children}
    </section>
  );
}

export type CardProps = { onClose: () => void; onStep: () => void };

export const SwitchedOff = ({ page }: { page: string }) => (
  <p>{page} is switched off, so this does nothing. You can switch it on in <Link href="/settings">Settings</Link>, under Workspace.</p>
);

export const useHidden = () => {
  const { preferences } = useAccountDay();
  return { ready: !!preferences.data, hidden: (page: string) => !!preferences.data?.hiddenPages.includes(page as never) };
};

export function BedCard({ onSleep, onWake, ...card }: CardProps & { onSleep: () => void; onWake: () => void }) {
  const { now } = useAccountDay();
  const { ready, hidden } = useHidden();
  const { summary, isLoading, goToBed, isGoingToBed } = useSleep();
  // Saving can take a moment. Once this card is closed, also when another bed card is open by then, it does nothing more.
  const here = useRef(false);
  useEffect(() => {
    here.current = true;
    return () => { here.current = false; };
  }, []);
  if (hidden("sleep")) return <Card title="Bed" {...card}><SwitchedOff page="Sleep" /></Card>;
  const night = !!now && isBedtime(now.minutes), noted = !!(summary?.bedTappedTonight || summary?.inBedSince);
  const waiting = !ready || !now || isLoading || isGoingToBed;
  const press = async () => {
    if (waiting) return;
    if ((!night || noted || (await goToBed(onWake))) && here.current) onSleep();
  };
  return (
    <Card title="Bed" {...card}>
      <p>
        {!now ? "One moment…"
          : !night ? "Bedtimes count from 6 PM to 6 AM, so this is only a nap. Nothing is saved."
          : noted ? "Fern already noted your bedtime tonight. Nothing more is saved."
          : "Fern notes the time and uses it to work out your sleep tomorrow morning."}
      </p>
      <button type="button" className="btn btn-a btn-sm" disabled={waiting} onClick={() => void press()}>
        <Icon n="moon" />{!night ? "Take a nap" : noted ? "Back to bed" : "Going to bed"}
      </button>
    </Card>
  );
}

export function PcCard(card: CardProps) {
  const { userId } = useAccountDay();
  const { ready, hidden } = useHidden();
  const flow = useFlowTimer();
  const noFlow = hidden("flow"), noProjects = hidden("projects");
  const doing = useQuery({
    queryKey: qk.ticketsDoing(userId),
    queryFn: readBetweenWrites(async () => {
      const result = await fetchDoingTickets();
      if (!result.ok) throw new Error("Could not read the tickets in Doing");
      return result.tickets;
    }),
    enabled: !!userId && ready && !noFlow && !noProjects,
    staleTime: 0,
  });
  if (noFlow) return <Card title="PC" {...card}><SwitchedOff page="Flow" /></Card>;
  const { summary, phase, remaining } = flow;
  if (!ready || !summary) return <Card title="PC" {...card}><p>One moment…</p></Card>;
  if (phase === "running" || phase === "paused") {
    return (
      <Card title="PC" {...card}>
        <p className="vh-what">{summary.active?.label || "Flow session"}</p>
        <p className="vh-clock" role="timer">{clockLabel(remaining)}{phase === "paused" ? " · paused" : ""}</p>
        <p>You can walk around. The session keeps going until you end it or the time is up.</p>
        <button type="button" className="btn btn-s btn-sm" disabled={flow.locked} onClick={flow.finish}>End session</button>
      </Card>
    );
  }
  return (
    <Card title="PC" {...card}>
      {phase === "break" && <p>Break: {clockLabel(remaining)} left.</p>}
      <p>{noProjects ? "Projects is switched off, so there are no tickets to pick." : doing.data?.length ? "Pick a ticket to work on." : doing.data && "You have no tickets in Doing."} A session is {summary.prefs.focusMinutes} minutes.</p>
      {!noProjects && (
        doing.isError ? <p role="alert">Could not read your tickets. <button type="button" className="vh-again" onClick={() => void doing.refetch()}>Try again</button></p>
          : !doing.data ? <p>Reading your tickets…</p>
          : doing.data.length > 0 && (
            <ul className="vh-list" aria-label="Tickets in Doing">
              {doing.data.map((t) => (
                <li key={t.id}>
                  <button type="button" disabled={flow.locked} onClick={() => flow.start({ label: flowLabelOf(t) })}>
                    <span>{refOf(t)}</span>{t.title}
                  </button>
                </li>
              ))}
            </ul>
          )
      )}
      <button type="button" className="btn btn-s btn-sm" disabled={flow.locked} onClick={() => flow.start({})}>Start without a ticket</button>
    </Card>
  );
}
