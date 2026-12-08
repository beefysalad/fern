"use client";

import { INTROS, shouldShowIntro, type IntroPage } from "@/lib/fern/intros";
import { NAVMETA } from "@/lib/fern/data";
import { Icon } from "../icon";
import { startTour, useActiveTour, useIntros } from "../hooks/intros";

/**
 * The first-visit card at the top of a page: what the page is for, with an optional guided tour.
 * Inline, never a modal, so the page under it stays usable. Any choice marks the page seen.
 */
export function PageIntro({ page }: { page: IntroPage }) {
  const { seen, markSeen } = useIntros();
  const touring = useActiveTour()?.page === page;
  if (touring || !shouldShowIntro(page, seen)) return null;
  const intro = INTROS[page];
  const titleId = `intro-${page}-t`;
  return (
    <section className="intro-card" aria-labelledby={titleId}>
      <span className="intro-ic" aria-hidden="true">
        <Icon n={NAVMETA[page][1]} />
      </span>
      <div className="intro-body">
        <b id={titleId}>{intro.title}</b>
        <p>{intro.body}</p>
        <div className="intro-acts">
          <button
            className="btn btn-a btn-sm"
            type="button"
            onClick={() => {
              markSeen(page);
              startTour(page);
            }}
          >
            Show me around
          </button>
          <button className="btn btn-s btn-sm" type="button" onClick={() => markSeen(page)}>
            Got it
          </button>
        </div>
      </div>
      <button className="icon-btn intro-x" type="button" aria-label="Dismiss" onClick={() => markSeen(page)}>
        <Icon n="x" />
      </button>
    </section>
  );
}
