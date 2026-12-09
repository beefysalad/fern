"use client";

import Link from "next/link";
import { useState } from "react";
import { briefingAge, groupBriefingItems, pickBriefing, safeLink, showEmptyBriefing, taskFromItem, type GroupedItem } from "@/lib/fern/briefing";
import { isLocked, lockAdding, lockUnsaved, unlock, type ItemLocks } from "@/lib/fern/briefing-locks";
import { diffDays, toDbDate } from "@/lib/fern/dates";
import { Icon } from "../icon";
import { useFern } from "../store";
import { useAccountDay } from "../hooks/account";
import { useBriefings } from "../hooks/briefings";

const HINT = "Brief me on today";
const PROMPTS = ["Brief me on today", "What needs me this morning?", "Summarise my Slack and Jira"];
const SAVE_ERROR = "Could not save, try again.";

/** Everything Claude wrote is untrusted: it is only ever rendered as plain text, and a link only when safeLink allows it. */
function Item({ item, tasked, unsaved, busy, onAdd }: {
  item: GroupedItem; tasked: boolean; unsaved: boolean; busy: boolean; onAdd: (item: GroupedItem) => void;
}) {
  const link = item.url ? safeLink(item.url) : null;
  return (
    <li className="bf-item">
      <div className="bf-item-body">
        <span className="bf-item-text">{item.text}</span>
        <span className="bf-item-meta">
          {item.source && <span className="bf-src">{item.source}</span>}
          {link && <a className="bf-link" href={link.href} target="_blank" rel="noopener noreferrer">{link.host}</a>}
        </span>
      </div>
      {tasked ? (
        <span className="bf-done"><Icon n="check" />Added to tasks</span>
      ) : unsaved ? (
        <span className="bf-done warn" role="status">Added, not saved</span>
      ) : (
        <button type="button" className="btn btn-s btn-sm bf-add" disabled={busy} onClick={() => onAdd(item)}>+ Task</button>
      )}
    </li>
  );
}

/** Today's briefing from Claude: the daily summary and what needs the person, or an invitation to ask for the first one. */
export function BriefingCard() {
  const { today, preferences } = useAccountDay();
  const { briefings, assistantConnected, loaded, error, hide, markTasked } = useBriefings();
  const { addTask } = useFern();
  const [open, setOpen] = useState(false);
  const [hint, setHint] = useState(false);
  const [revealed, setRevealed] = useState<string | null>(null);
  const [locks, setLocks] = useState<ItemLocks>({});
  const [failed, setFailed] = useState(false);

  if (!loaded || error || !today || !preferences.data) return null;
  const picked = pickBriefing(briefings, today);
  if (!picked) {
    if (!showEmptyBriefing(assistantConnected, briefings.length > 0)) return null;
    return (
      <section className="td-card bf bf-empty" aria-label="Briefing" data-tour="today-briefing">
        <header className="bf-head">
          <Icon n="spark" />
          <h3>Briefing</h3>
        </header>
        <div className="bf-body">
          <p className="bf-sum">Ask Claude for a briefing and it will appear here.</p>
          <div className="bf-prompts">
            {PROMPTS.map((p) => <span className="td-chip sm" key={p}>{p}</span>)}
          </div>
        </div>
      </section>
    );
  }

  const { briefing, stale } = picked;
  if (briefing.dismissed && revealed !== briefing.id) {
    return (
      <div className="bf-hidden" role="group" aria-label="Briefing hidden">
        <Icon n="spark" />
        <span>Briefing hidden for today</span>
        <button type="button" className="btn btn-s btn-sm" onClick={() => { setFailed(false); setRevealed(briefing.id); }}>Show</button>
      </div>
    );
  }

  const { needs, more } = groupBriefingItems(briefing);
  const shown = open ? [...needs, ...more] : needs;
  const age = briefingAge(briefing.updatedAt, new Date(), preferences.data.timeZone);
  const dayLabel = toDbDate(briefing.forDate).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "long" });
  const staleDays = diffDays(briefing.forDate, today);
  const taskedIds = new Set(briefing.taskedItems);

  const onHide = () => {
    setFailed(false);
    setRevealed(null);
    hide.mutate(briefing.id, { onError: () => setFailed(true) });
  };
  const onAdd = (item: GroupedItem) => {
    const key = `${briefing.id}:${item.id}`;
    if (isLocked(locks, key) || taskedIds.has(item.id)) return;
    setFailed(false);
    setLocks((l) => lockAdding(l, key));
    // The lock ends only on a real signal: the briefing recorded the task, or the task was never created.
    addTask(taskFromItem(item), () => {
      markTasked.mutate({ id: briefing.id, itemId: item.id }, {
        onError: () => { setLocks((l) => lockUnsaved(l, key)); setFailed(true); },
        onSettled: () => setLocks((l) => unlock(l, key, "adding")),
      });
    }, () => setLocks((l) => unlock(l, key, "adding")));
  };

  return (
    <section className={`td-card bf${stale ? " is-stale" : ""}`} aria-label="Briefing" data-tour="today-briefing">
      <header className="bf-head">
        <Icon n="spark" />
        <h3>Briefing</h3>
        <span className={`bf-chip${stale ? " warn" : ""}`}>Written by Claude · {age}</span>
        {briefing.sources.length > 0 && <span className="bf-from">from {briefing.sources.join(", ")}</span>}
        <Link className="link bf-all" href="/briefings">All briefings</Link>
        <button type="button" className="bf-x" aria-label="Hide briefing for today" disabled={hide.isPending} onClick={onHide}><Icon n="x" /></button>
      </header>
      <div className="bf-body">
        {stale && <p className="bf-stale">This is from {staleDays === -1 ? "yesterday" : dayLabel}. Ask Claude for today&apos;s.</p>}
        <p className="bf-sum">{briefing.summary}</p>
        {shown.length > 0 && (
          <ul className="bf-list">
            {shown.map((item) => {
              const lock = isLocked(locks, `${briefing.id}:${item.id}`);
              return <Item key={item.id} item={item} tasked={taskedIds.has(item.id)} unsaved={lock === "unsaved"} busy={lock === "adding"} onAdd={onAdd} />;
            })}
          </ul>
        )}
        {more.length > 0 && (
          <button type="button" className="link bf-more" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
            {open ? "Show less" : `Show ${more.length} more`}
          </button>
        )}
        {failed && <p className="bf-err" role="alert">{SAVE_ERROR}</p>}
      </div>
      <footer className="bf-foot">
        <span>Claude wrote this from your apps. Fern cannot check it.</span>
        <button type="button" className="link" aria-expanded={hint} onClick={() => setHint((h) => !h)}>{hint ? "Hide" : "Refresh with Claude"}</button>
      </footer>
      {hint && <div className="bf-hint">In Claude, say: <b>&ldquo;{HINT}&rdquo;</b></div>}
    </section>
  );
}
