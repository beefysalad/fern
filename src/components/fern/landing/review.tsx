"use client";

import { useState } from "react";
import { fetchComments } from "@/app/actions/feedback";
import type { MyFeedback, PublicComment, ReviewSummary } from "@/server/feedback";
import { AboutNav } from "./site-nav";
import { SiteFooter } from "./site-footer";
import { FeedbackForm, Stars } from "../feedback-form";

const ago = (iso: string) => {
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
  if (days < 1) return "today";
  if (days < 14) return days === 1 ? "yesterday" : `${days} days ago`;
  if (days < 60) return `${Math.floor(days / 7)} weeks ago`;
  return new Date(iso).toLocaleDateString("en-US", { month: "short", year: "numeric" });
};

export function ReviewPage({ summary, signedIn, initial }: { summary: ReviewSummary; signedIn: boolean; initial: MyFeedback | null }) {
  const [items, setItems] = useState<PublicComment[] | null>(null);
  const [open, setOpen] = useState(false);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const peak = Math.max(...summary.stars, 1);

  const load = async (skip: number) => {
    setBusy(true);
    setError(false);
    try {
      const page = await fetchComments(skip);
      setItems((old) => [...(skip ? old ?? [] : []), ...page.items]);
      setMore(page.more);
    } catch { setError(true); }
    setBusy(false);
  };
  const toggle = () => {
    setOpen((v) => !v);
    if (!open && items === null) void load(0);
  };

  return (
    <div id="aboutPage">
      <AboutNav />
      <main className="sec about-top rvw">
        <div className="rv-grid">
          <div>
            <span className="rv-eyebrow">Feedback</span>
            <h1>Enjoyed Fern?<br />Tell me how it is going.</h1>
            <p className="rv-lead">Fern is built by one person, and every note shapes what gets built next. A rating takes ten seconds. A few words take a minute and help even more.</p>
            <div className="rv-card"><FeedbackForm initial={initial} signedIn={signedIn} /></div>
          </div>
          <aside className="rv-card rv-side">
            <h2>What people rate Fern</h2>
            {summary.count === 0 ? (
              <p className="rv-empty">No ratings yet. Yours could be the first.</p>
            ) : (
              <>
                <div className="rv-avg"><b>{summary.average?.toFixed(1)}</b><div><Stars value={Math.round(summary.average ?? 0)} size={18} /><span>from {summary.count} {summary.count === 1 ? "rating" : "ratings"}</span></div></div>
                <div className="rv-bars">
                  {[5, 4, 3, 2, 1].map((n) => (
                    <div key={n}><span>{n} ★</span><i><u style={{ width: `${(summary.stars[n - 1] / peak) * 100}%` }} /></i><span>{summary.stars[n - 1]}</span></div>
                  ))}
                </div>
              </>
            )}
            {summary.comments > 0 && (
              <div className="rv-cm">
                <button type="button" className={"btn btn-sm " + (open ? "btn-s" : "btn-a")} aria-expanded={open} onClick={toggle}>{open ? "Hide comments" : `Read comments (${summary.comments})`}</button>
                {open && (
                  <div className="rv-list">
                    {items?.map((c) => (
                      <div key={c.id} className="rv-c">
                        <div><Stars value={c.rating} size={14} /><b>{c.name}</b><span className="rv-when">{ago(c.createdAt)}</span></div>
                        <p>{c.message}</p>
                      </div>
                    ))}
                    {busy && <p className="rv-empty">Loading…</p>}
                    {error && <p className="rv-err" role="alert">Couldn&apos;t load comments. <button type="button" className="rv-link" onClick={() => void load(items?.length ?? 0)}>Try again</button></p>}
                    {more && !busy && <button type="button" className="btn btn-s btn-sm" onClick={() => void load(items?.length ?? 0)}>Show more</button>}
                  </div>
                )}
              </div>
            )}
          </aside>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
