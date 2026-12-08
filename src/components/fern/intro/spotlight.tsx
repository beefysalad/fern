"use client";

import { useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { usePathname } from "next/navigation";
import { INTROS, type IntroPage } from "@/lib/fern/intros";
import { Icon } from "../icon";
import { endTour, startTour, tourTarget, useActiveTour, useIntros, type ActiveTour } from "../hooks/intros";

type Layout = { top: number; left: number; width: number; height: number; popH: number; phone: boolean };
const PAD = 6;
const GAP = 12;
const POP_W = 320;
const PHONE = 640;

const sameLayout = (a: Layout | null, b: Layout) =>
  !!a && a.top === b.top && a.left === b.left && a.width === b.width && a.height === b.height && a.popH === b.popH && a.phone === b.phone;

/** Starts a page's tour from the top bar. Shown only on pages that have one. */
export function TourButton({ page }: { page: IntroPage }) {
  const { markSeen } = useIntros();
  return (
    <button
      className="icon-btn spot-btn"
      type="button"
      aria-label={`Show me around ${INTROS[page].title.replace(/^This is (your )?/, "")}`}
      title="Show me around this page"
      onClick={() => {
        markSeen(page);
        startTour(page);
      }}
    >
      <Icon n="help" />
    </button>
  );
}

/** Mounted once in the app shell. Each new tour gets a fresh Tour, so its step and focus start over. */
export function Spotlight() {
  const tour = useActiveTour();
  return tour ? <Tour key={tour.id} tour={tour} /> : null;
}

/**
 * The guided tour: dims the page, rings one control at a time and says what it does.
 * Esc, Skip, the close button or a click on the dimmed page ends it; so does leaving the page.
 */
function Tour({ tour }: { tour: ActiveTour }) {
  const pathname = usePathname();
  const [startedOn] = useState(pathname);
  const [returnTo] = useState(() => document.activeElement as HTMLElement | null);
  const [i, setI] = useState(0);
  const [layout, setLayout] = useState<Layout | null>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const primaryRef = useRef<HTMLButtonElement>(null);
  const stop = tour.stops[i];

  const close = useCallback(() => {
    endTour();
    returnTo?.focus?.();
  }, [returnTo]);

  useEffect(() => {
    if (pathname !== startedOn) endTour();
  }, [pathname, startedOn]);

  // Bring the current control into view, then follow it as the page scrolls, resizes or reflows.
  useEffect(() => {
    const el = tourTarget(stop.target);
    if (!(el instanceof HTMLElement)) {
      endTour();
      return;
    }
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({ block: "center", inline: "nearest", behavior: reduced ? "auto" : "smooth" });
    let last: Layout | null = null;
    let frame = 0;
    const measure = () => {
      const r = el.getBoundingClientRect();
      const next = {
        top: r.top - PAD,
        left: r.left - PAD,
        width: r.width + PAD * 2,
        height: r.height + PAD * 2,
        popH: popRef.current?.offsetHeight ?? 180,
        phone: window.innerWidth <= PHONE,
      };
      if (!sameLayout(last, next)) {
        last = next;
        setLayout(next);
      }
      frame = requestAnimationFrame(measure);
    };
    frame = requestAnimationFrame(measure);
    return () => cancelAnimationFrame(frame);
  }, [stop]);

  // Each step puts focus on its main button, so Enter moves on and screen readers hear the new step.
  const shown = layout !== null;
  useEffect(() => {
    if (shown) primaryRef.current?.focus({ preventScroll: true });
  }, [shown, i]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        close();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [close]);

  if (!layout) return null;

  const { popH, phone, ...box } = layout;
  const last = i === tour.stops.length - 1;
  const below = box.top + box.height + GAP + popH <= window.innerHeight - 8 || box.top - GAP - popH < 8;
  const popStyle = phone
    ? undefined
    : {
        width: POP_W,
        top: below ? box.top + box.height + GAP : box.top - GAP - popH,
        left: Math.min(Math.max(box.left, 12), window.innerWidth - POP_W - 12),
      };

  // Keep Tab inside the step card while the tour is open.
  const trap = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "Tab" || !popRef.current) return;
    const items = [...popRef.current.querySelectorAll<HTMLElement>("button")];
    const first = items[0];
    const end = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      end.focus();
    } else if (!e.shiftKey && document.activeElement === end) {
      e.preventDefault();
      first.focus();
    }
  };

  // Portalled to #app (not inside the view) so no transformed ancestor shifts the fixed layers, while the chosen accent still applies.
  return createPortal(
    <div className="spot">
      <div className="spot-scrim" onClick={close} aria-hidden="true" />
      <div className="spot-ring" style={box} aria-hidden="true" />
      <div
        ref={popRef}
        className={"spot-pop" + (phone ? " sheet" : "")}
        style={popStyle}
        role="dialog"
        aria-modal="true"
        aria-labelledby="spot-t"
        aria-describedby="spot-b"
        onKeyDown={trap}
      >
        <div className="spot-top">
          <span className="spot-n" aria-live="polite">
            {i + 1} of {tour.stops.length}
          </span>
          <button className="icon-btn spot-x" type="button" aria-label="End the tour" onClick={close}>
            <Icon n="x" />
          </button>
        </div>
        <b id="spot-t">{stop.title}</b>
        <p id="spot-b">{stop.body}</p>
        <div className="spot-acts">
          {i > 0 ? (
            <button className="btn btn-s btn-sm" type="button" onClick={() => setI(i - 1)}>
              Back
            </button>
          ) : (
            <button className="btn btn-sm spot-skip" type="button" onClick={close}>
              Skip
            </button>
          )}
          <button ref={primaryRef} className="btn btn-a btn-sm" type="button" onClick={() => (last ? close() : setI(i + 1))}>
            {last ? "Done" : "Next"}
          </button>
        </div>
      </div>
    </div>,
    document.getElementById("app") ?? document.body,
  );
}
