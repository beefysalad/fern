"use client";

import { useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { fetchComments } from "@/app/actions/feedback";
import type { CommentFilter, MyFeedback, PublicComment, ReviewSummary } from "@/server/feedback";
import { Icon } from "../icon";
import { AboutNav } from "./site-nav";
import { SiteFooter } from "./site-footer";
import { Rv } from "./reveal";
import { ScrollFx } from "./scroll-fx";
import { FeedbackForm, Stars } from "../feedback-form";
import Link from "next/link";

/** Month and year in UTC so the server render and the browser agree on the label. */
const monthYear = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });

const noSubscribe = () => () => {};
const clientNow = () => Math.floor(Date.now() / 3_600_000) * 3_600_000;
const serverNow = () => null;

/** Relative labels need the current time, so they are only used after hydration (see `now`). */
const ago = (iso: string, now: number | null) => {
  if (now === null) return monthYear(iso);
  const days = Math.floor((now - new Date(iso).getTime()) / 86_400_000);
  if (days < 1) return "today";
  if (days < 14) return days === 1 ? "yesterday" : `${days} days ago`;
  if (days < 60) return `${Math.floor(days / 7)} weeks ago`;
  return monthYear(iso);
};

const FILTERS: [CommentFilter, string][] = [["all", "All"], ["5", "5 stars"], ["4", "4 stars"], ["low", "3 and below"]];

export function ReviewPage({ summary, signedIn, initial, firstComments }: { summary: ReviewSummary; signedIn: boolean; initial: MyFeedback | null; firstComments: { items: PublicComment[]; more: boolean } }) {
  const [items, setItems] = useState<PublicComment[]>(firstComments.items);
  const [more, setMore] = useState(firstComments.more);
  const [filter, setFilter] = useState<CommentFilter>("all");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const req = useRef(0);
  const now = useSyncExternalStore(noSubscribe, clientNow, serverNow);
  const peak = Math.max(...summary.stars, 1);

  /** Loads a page for the given filter; a slower answer for a filter the reader has already left is dropped. */
  const load = async (skip: number, f: CommentFilter) => {
    const id = ++req.current;
    setBusy(true);
    setError(false);
    try {
      const page = await fetchComments(skip, f);
      if (id !== req.current) return;
      setItems((old) => [...(skip ? old : []), ...page.items]);
      setMore(page.more);
    } catch {
      if (id === req.current) setError(true);
    }
    if (id === req.current) setBusy(false);
  };
  const pick = (f: CommentFilter) => {
    if (f === filter) return;
    setFilter(f);
    setItems([]);
    setMore(false);
    void load(0, f);
  };

  return (
    <div id="aboutPage" className="ab">
      <ScrollFx />
      <AboutNav tabs current="review" />
      <main>
        <section className="ab-hero ab-hero-rv">
          <div className="ab-in">
            <Rv className="ab-eye" always>Reviews</Rv>
            <Rv as="h1" always>Enjoyed Fern?<br />Tell me how it is going.</Rv>
            <Rv as="p" className="ab-lead" always>
              Fern is built by one person, and every note shapes what gets built next. A rating takes ten seconds. A few words take a minute and help even more.
            </Rv>
            <div className="ab-rv-grid">
              <Rv className="ab-rv-sum" always>
                <aside className="ab-card" aria-label="Ratings summary">
                  <div className="ab-k">What people rate Fern</div>
                  {summary.count === 0 ? (
                    <p className="ab-empty">No ratings yet. Yours could be the first.</p>
                  ) : (
                    <>
                      <div className="ab-avg">
                        <b>{summary.average?.toFixed(1)}</b>
                        <div>
                          <Stars value={Math.round(summary.average ?? 0)} size={20} />
                          <span>from {summary.count} {summary.count === 1 ? "rating" : "ratings"}</span>
                        </div>
                      </div>
                      <div className="ab-bars">
                        {[5, 4, 3, 2, 1].map((n) => (
                          <div key={n}>
                            <span>{n} ★</span>
                            <i><u style={{ "--w": summary.stars[n - 1] / peak } as CSSProperties} /></i>
                            <span>{summary.stars[n - 1]}</span>
                          </div>
                        ))}
                      </div>
                    </>
                  )}
                </aside>
              </Rv>
              <Rv className="ab-rv-form" always>
                <div className="ab-card ab-formcard"><FeedbackForm initial={initial} signedIn={signedIn} /></div>
              </Rv>
            </div>
          </div>
        </section>

        {summary.comments > 0 && (
          <section className="ab-s alt" id="comments">
            <div className="ab-in">
              <Rv className="ab-eye">What people say</Rv>
              <Rv as="h2">Kind words and honest notes.</Rv>
              <div className="ab-chipbar" role="group" aria-label="Filter comments by rating">
                {FILTERS.map(([f, label]) => (
                  <button key={f} type="button" className={"ab-fchip" + (filter === f ? " on" : "")} aria-pressed={filter === f} onClick={() => pick(f)}>{label}</button>
                ))}
              </div>
              <div className="ab-cm" aria-live="polite" aria-busy={busy}>
                {items.map((c, i) => (
                  <Rv key={c.id} className="ab-cell" style={{ "--i": i % 3 } as CSSProperties}>
                    <article className="ab-card ab-c">
                      <Stars value={c.rating} size={16} />
                      <p>{c.message}</p>
                      <div className="ab-c-by">
                        <span className="ab-av" aria-hidden="true">{c.name.charAt(0).toUpperCase()}</span>
                        <b>{c.name}</b>
                        <span className="ab-when">{ago(c.createdAt, now)}</span>
                      </div>
                    </article>
                  </Rv>
                ))}
              </div>
              {!busy && !error && items.length === 0 && <p className="ab-empty ab-center-t">No comments with that rating yet.</p>}
              {busy && <p className="ab-empty ab-center-t">Loading…</p>}
              {error && (
                <p className="rv-err ab-center-t" role="alert">
                  Couldn&apos;t load comments. <button type="button" className="rv-link" onClick={() => void load(items.length, filter)}>Try again</button>
                </p>
              )}
              {more && !busy && (
                <div className="ab-center-t ab-more">
                  <button type="button" className="btn btn-s ab-btn" onClick={() => void load(items.length, filter)}>Show more</button>
                </div>
              )}
            </div>
          </section>
        )}

        <section className="ab-s">
          <div className="ab-in">
            <Rv className="ab-end">
              <h2>Curious who builds this?</h2>
              <p>One engineer, a lot of graph paper and either strong coffee or a white Monster.</p>
              <Link className="btn btn-s ab-btn" href="/developer">Meet the developer <Icon n="arrow" /></Link>
            </Rv>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
