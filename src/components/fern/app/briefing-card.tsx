"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { briefingAge, briefingApps, briefingIsQuiet, hiddenToday, itemAge, pickBriefing, safeLink, showEmptyBriefing, todayItems, type GroupedItem } from "@/lib/fern/briefing";
import { diffDays, toDbDate } from "@/lib/fern/dates";
import { Icon } from "../icon";
import { useAccountDay } from "../hooks/account";
import { useBriefings } from "../hooks/briefings";

const HINT = "Brief me on today";
const PROMPTS = ["Brief me on today", "What needs me this morning?", "Summarise my Slack and Jira"];
const SAVE_ERROR = "Could not save, try again.";

/** Everything an assistant wrote is untrusted: it is only ever rendered as plain text, and a link only when safeLink allows it. Adding to tasks lives on the Briefings page. */
function Item({ item, today }: { item: GroupedItem; today: string }) {
  const link = item.url ? safeLink(item.url) : null;
  // An item from today needs no label; an older one says so.
  const age = item.when && item.when !== today ? itemAge(item.when, today) : null;
  return (
    <li className="bfc-item">
      <span className="bfc-dot" aria-hidden="true" />
      <span className="bfc-text">{item.text}</span>
      {(item.source || link || age) && (
        <span className="bfc-meta">
          {age && <span>{age}</span>}
          {item.source && <span className="bfc-src">{item.source}</span>}
          {link && <a className="bf-link" href={link.href} target="_blank" rel="noopener noreferrer">{link.host}</a>}
        </span>
      )}
    </li>
  );
}

/** Today's briefing from your assistant: the daily summary and what needs the person, or an invitation to ask for the first one. */
export function BriefingCard({ hello = null }: { hello?: ReactNode }) {
  const { today, preferences } = useAccountDay();
  const { briefings, assistantConnected, loaded, error, hide } = useBriefings();
  const [hint, setHint] = useState(false);
  const [revealed, setRevealed] = useState<string | null>(null);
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
          <p className="bf-sum">Ask your assistant for a briefing and it will appear here.</p>
          <div className="bf-prompts">
            {PROMPTS.map((p) => <span className="td-chip sm" key={p}>{p}</span>)}
          </div>
        </div>
      </section>
    );
  }

  const { briefing, stale } = picked;
  if (hiddenToday(briefing, today, preferences.data.timeZone) && revealed !== briefing.id) {
    return (
      <div className="bf-hidden" role="group" aria-label="Briefing hidden">
        <Icon n="spark" />
        <span>Briefing hidden for today</span>
        <button type="button" className="btn btn-s btn-sm" onClick={() => { setFailed(false); setRevealed(briefing.id); }}>Show</button>
      </div>
    );
  }

  const { shown, needs, total } = todayItems(briefing);
  const apps = briefingApps(briefing.sources);
  const age = briefingAge(briefing.updatedAt, new Date(), preferences.data.timeZone);
  const dayLabel = toDbDate(briefing.forDate).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "long" });
  const staleDays = diffDays(briefing.forDate, today);

  const onHide = () => {
    setFailed(false);
    setRevealed(null);
    hide.mutate(briefing.id, { onError: () => setFailed(true) });
  };

  if (briefingIsQuiet(needs, -staleDays)) {
    const when = staleDays === -1 ? "yesterday" : dayLabel;
    // An old briefing never claims anything about today: it says what day it is from.
    const line = !stale
      ? "Nothing needs you today."
      : needs === 0 ? `No action items in ${when}'s briefing. Ask your assistant for today's.` : `Your last briefing is from ${when}. Ask your assistant for today's.`;
    return (
      <section className="bfc-quiet" aria-label="Briefing" data-tour="today-briefing">
        <p className="bfc-quiet-t">
          {hello}{line} <span className="bfc-quiet-by">Your assistant · {age}</span>
        </p>
        <Link className="link" href={`/briefings?b=${briefing.id}`}>View briefing</Link>
        <button type="button" className="bf-x" aria-label="Hide briefing for today" disabled={hide.isPending} onClick={onHide}><Icon n="x" /></button>
      </section>
    );
  }

  return (
    <section className={`td-card bfc${stale ? " is-stale" : ""}`} aria-label="Briefing" data-tour="today-briefing">
      <div className="bfc-top">
        <p className="bfc-sum">
          {stale && <span className="bfc-stale">From {staleDays === -1 ? "yesterday" : dayLabel}. </span>}
          {hello}{briefing.summary}
        </p>
        <button type="button" className="bf-x" aria-label="Hide briefing for today" disabled={hide.isPending} onClick={onHide}><Icon n="x" /></button>
      </div>
      {shown.length > 0 && (
        <ul className="bfc-list">
          {shown.map((item) => <Item key={item.id} item={item} today={today} />)}
        </ul>
      )}
      {failed && <p className="bf-err" role="alert">{SAVE_ERROR}</p>}
      <div className="bfc-foot">
        {total > shown.length ? <Link className="link" href={`/briefings?b=${briefing.id}`}>View all {total}</Link> : <Link className="link" href={`/briefings?b=${briefing.id}`}>All briefings</Link>}
        <span className="bfc-note">Your assistant · {age}{apps.length > 0 ? ` · ${apps.join(", ")}` : ""}</span>
        <button type="button" className="link bfc-refresh" aria-expanded={hint} onClick={() => setHint((h) => !h)}>{hint ? "Hide" : "Refresh"}</button>
      </div>
      {hint && <div className="bf-hint">Ask your assistant: <b>&ldquo;{HINT}&rdquo;</b></div>}
    </section>
  );
}
