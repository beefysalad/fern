"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { refOf } from "@/lib/fern/tickets";
import { useAccountDay } from "../../hooks/account";
import { useEarned } from "../../hooks/earned";
import { vaultQueryOptions } from "../../hooks/vault";
import { Again, Card, SwitchedOff, useHidden, type CardProps } from "./cards";
import { finished } from "./day";

/** The shelf in the gym. A cup stays when the streak ends, and when the habit is archived. */
export function CupsCard(card: CardProps) {
  const { ready, hidden } = useHidden();
  const off = hidden("habits"), { data, isError, refetch } = useEarned(ready && !off);
  return (
    <Card title="Trophy shelf" {...card}>
      {off ? <SwitchedOff page="Habits" /> : isError && !data ? <Again what="habits" retry={refetch} /> : !data ? <p>One moment…</p> : !data.cups.length ? (
        <p>Empty for now. Keep a habit for 30 days in a row and a cup goes here, for good.</p>
      ) : (
        <>
          <ul className="vh-list vh-tasks" aria-label="Your cups">
            {data.cups.map((c) => <li key={c.id}>{c.name}<small>{c.best} {c.unit} in a row</small></li>)}
          </ul>
          <p>A cup stays, also when the streak ends.</p>
        </>
      )}
    </Card>
  );
}

/** The last bookshelf in the library: everything finished in Vault. */
export function FinishedCard(card: CardProps) {
  const { userId } = useAccountDay();
  const { ready, hidden } = useHidden();
  const off = hidden("vault"), { data, isError, refetch } = useQuery({ ...vaultQueryOptions(userId), enabled: !!userId && ready && !off });
  const books = finished(data ?? []);
  return (
    <Card title="Finished shelf" {...card}>
      {off ? <SwitchedOff page="Vault" /> : isError && !data ? <Again what="Vault" retry={refetch} /> : !data ? <p>One moment…</p> : !books.length ? (
        <p>Empty for now. Finish something in your <Link href="/vault">Vault</Link> and it becomes a book here.</p>
      ) : (
        <>
          <p>{books.length} finished in your <Link href="/vault">Vault</Link>. Each one is a book here.</p>
          <ul className="vh-list vh-tasks" aria-label="Finished">{books.map((b) => <li key={b.id}>{b.title}</li>)}</ul>
        </>
      )}
    </Card>
  );
}

const month = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "long", year: "numeric" });
/** The wall next to the whiteboard: a picture for each finished epic. */
export function PicturesCard(card: CardProps) {
  const { ready, hidden } = useHidden();
  const off = hidden("projects"), { data, isError, refetch } = useEarned(ready && !off);
  return (
    <Card title="Pictures" {...card}>
      {off ? <SwitchedOff page="Projects" /> : isError && !data ? <Again what="projects" retry={refetch} /> : !data ? <p>One moment…</p> : !data.epics.length ? (
        <p>A bare wall for now. Finish an epic in <Link href="/projects">Projects</Link> and its picture goes up here.</p>
      ) : (
        <>
          <ul className="vh-list vh-tasks" aria-label="Finished epics">
            {data.epics.map((e) => <li key={e.id}><Link href={`/projects/${e.key}/${e.number}`}>{refOf(e)}</Link> {e.title}<small>Finished in {month(e.doneAt)}</small></li>)}
          </ul>
          {data.epics.length > 2 && <p>The newest two hang on the wall.</p>}
        </>
      )}
    </Card>
  );
}
