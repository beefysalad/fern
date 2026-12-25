"use client";

import Link from "next/link";
import { formatAmount } from "@/lib/fern/habit-ui";
import { filterVault, isWatching, lengthLabel, progressLabel, watchButton, type VaultItemView, type VaultKind } from "@/lib/fern/vault";
import type { Doing } from "@/lib/fern/virtual-home-store";
import type { HabitSummary } from "@/server/habits";
import { useHabits } from "../../hooks/habits";
import { useVault } from "../../hooks/vault";
import { Icon } from "../../icon";
import { Card, SwitchedOff, useHidden, type CardProps } from "./cards";

const KIND: Record<VaultKind, string> = { MOVIE: "Movie", SERIES: "Series", VIDEO: "Video", ARTICLE: "Article" };
const SHELF = {
  tv: { title: "TV", kinds: ["MOVIE", "SERIES", "VIDEO"] as VaultKind[], ask: "Pick something to watch.", none: "There is nothing to watch in your Vault. Save a movie, series or video there and it shows up here." },
  chair: { title: "Reading chair", kinds: ["ARTICLE"] as VaultKind[], ask: "Pick something to read.", none: "There is nothing to read in your Vault. Save an article there and it shows up here." },
};
const about = (item: VaultItemView) =>
  [KIND[item.kind], isWatching(item) && ["Watching", progressLabel(item)].filter(Boolean).join(" "), lengthLabel(item)].filter(Boolean).join(" · ");

type DoingProps = CardProps & { doing: Doing | null; onDone: () => void };

/** The TV and the reading chair: what is waiting in Vault. Picking something seats the character and saves nothing. */
export function ShelfCard({ use, ...props }: DoingProps & { use: "tv" | "chair"; onPick: (item: string) => void }) {
  const { ready, hidden } = useHidden();
  const { title } = SHELF[use], card = { title, onClose: props.onClose, onStep: props.onStep };
  if (hidden("vault")) return <Card {...card}><SwitchedOff page="Vault" /></Card>;
  if (!ready) return <Card {...card}><p>One moment…</p></Card>;
  return <Shelf use={use} {...props} />;
}

function Shelf({ use, doing, onPick, onDone, ...rest }: DoingProps & { use: "tv" | "chair"; onPick: (item: string) => void }) {
  const { items, loading, error, retry, editItem } = useVault();
  const { title, kinds, ask, none } = SHELF[use], card = { title, ...rest };
  if (error) return <Card {...card}><p role="alert">Could not read your Vault. <button type="button" className="vh-again" onClick={retry}>Try again</button></p></Card>;
  if (loading) return <Card {...card}><p>Reading your Vault…</p></Card>;
  const waiting = filterVault(items, { kind: "all", windowMins: null, includeUnknown: true, sort: "newest" }).shown.filter((i) => kinds.includes(i.kind));
  const now = doing?.use === use && waiting.find((i) => i.id === doing.item);
  // Its own key, so the card takes focus again when what you pressed is gone.
  if (now) return <Card key="now" {...card}><Now item={now} onStart={() => void editItem(now.id, { watching: true })} onDone={onDone} /></Card>;
  return (
    <Card key="pick" {...card}>
      {waiting.length === 0 ? <p>{none} <Link href="/vault">Open Vault</Link></p> : (
        <>
          <p>{ask}</p>
          <ul className="vh-list" aria-label="Waiting in your Vault">
            {waiting.map((i) => (
              <li key={i.id}><button type="button" onClick={() => onPick(i.id)}>{i.title}<small>{about(i)}</small></button></li>
            ))}
          </ul>
        </>
      )}
    </Card>
  );
}

function Now({ item, onStart, onDone }: { item: VaultItemView; onStart: () => void; onDone: () => void }) {
  const action = watchButton(item), article = item.kind === "ARTICLE", watching = isWatching(item);
  // Without a watch link or an address of its own, Vault opens the page about a film.
  const onlyAbout = action?.kind === "open" && !item.url;
  return (
    <>
      <p className="vh-what">{item.title}</p>
      <p>{about(item)}</p>
      {!action ? <p>It has no link. You can add one in <Link href="/vault">Vault</Link>.</p>
        : onlyAbout && <p>It has no watch link, so this opens its page on TMDB. You can add one in <Link href="/vault">Vault</Link>.</p>}
      <p>
        {watching ? "Your Vault says you are watching this series."
          : item.kind === "SERIES" ? "Start watching marks the series in your Vault. Until then, only your character shows it."
          : `Only your character shows that you are ${article ? "reading" : "watching"}. Nothing changes in your Vault.`}
      </p>
      <div className="vh-acts">
        {action && (
          <a className="btn btn-a btn-sm" href={action.href} target="_blank" rel="noopener noreferrer">{article ? "Open" : action.label}<Icon n="out" /></a>
        )}
        {item.kind === "SERIES" && !watching && <button type="button" className="btn btn-s btn-sm" onClick={onStart}>Start watching</button>}
        <button type="button" className="btn btn-s btn-sm" onClick={onDone}>I&apos;m done</button>
      </div>
    </>
  );
}

/** The music deck: a way out to Spotify. Fern does not know what plays there. */
export function DeckCard({ doing, onPick, onDone, ...card }: DoingProps & { onPick: () => void }) {
  const listening = doing?.use === "deck";
  return (
    <Card title="Music deck" {...card}>
      <p>{listening ? "Your character is listening. Only Virtual Home shows this." : "Opens Spotify in a new tab, and your character puts a record on. Nothing is saved."}</p>
      <div className="vh-acts">
        <a className="btn btn-a btn-sm" href="https://open.spotify.com/" target="_blank" rel="noopener noreferrer" onClick={onPick}>Open Spotify<Icon n="out" /></a>
        {listening && <button type="button" className="btn btn-s btn-sm" onClick={onDone}>I&apos;m done</button>}
      </div>
    </Card>
  );
}

/** The treadmill: today's habits, with the same buttons as the Habits page. */
export function TreadmillCard(card: CardProps) {
  const { ready, hidden } = useHidden();
  return (
    <Card title="Treadmill" {...card}>
      {hidden("habits") ? <SwitchedOff page="Habits" /> : ready ? <Habits /> : <p>One moment…</p>}
    </Card>
  );
}

function Habits() {
  const { habits, due, today, isPending, isError, data, refetch, toggle, add } = useHabits();
  if (isError && !data) return <p role="alert">Could not read your habits. <button type="button" className="vh-again" onClick={() => void refetch()}>Try again</button></p>;
  if (isPending || !today) return <p>Reading your habits…</p>;
  if (!due.length) return <p>{habits.length ? "No habits for today." : "You have no habits yet."} <Link href="/habits">Open Habits</Link></p>;
  return (
    <>
      <p>Today&apos;s habits, {due.filter((h) => h.doneToday).length} of {due.length} done.</p>
      <ul className="vh-list" aria-label="Today's habits">
        {due.map((h) => <Habit key={h.id} h={h} onToggle={() => toggle(h.id, today)} onAdd={(amount) => add(h.id, today, amount)} />)}
      </ul>
    </>
  );
}

function Habit({ h, onToggle, onAdd }: { h: HabitSummary; onToggle: () => void; onAdd: (amount: number) => void }) {
  // Like the Habits page: a weekly habit is ticked off, even one with an amount.
  const target = h.schedule === "WEEKLY" ? null : h.target, step = h.step ?? 1;
  return (
    <li className="vh-habit">
      <span>{h.name}{target !== null && <small>{formatAmount(h.amountToday ?? 0, h.unit)} of {formatAmount(target, h.unit)}</small>}</span>
      {h.doneToday ? <button type="button" className="btn btn-s btn-sm" aria-label={`${h.name} done. Undo`} onClick={onToggle}><Icon n="check" />Done</button>
        : target !== null ? <button type="button" className="btn btn-s btn-sm" aria-label={`Add ${formatAmount(step, h.unit)} to ${h.name}`} onClick={() => onAdd(step)}>+{formatAmount(step, h.unit)}</button>
        : <button type="button" className="btn btn-s btn-sm" aria-label={`Mark ${h.name} done`} onClick={onToggle}>Mark done</button>}
    </li>
  );
}
