"use client";

import { useEffect, useRef } from "react";

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/**
 * Scroll motion for the About, Developer and Reviews pages, driven by data attributes so the pages
 * themselves stay server components:
 *   data-par="0.1"   drifts vertically against the scroll (parallax); the parent must not be moved
 *   data-parx="0.1"  drifts sideways, like the landing page's marquee rows
 *   data-prog        sets --p (0..1) as the element passes through the viewport and lights its
 *                    [data-at="0.4"] children once --p reaches that value
 * Also draws the thin progress bar. One passive scroll listener, batched with requestAnimationFrame,
 * writing styles straight to the DOM (no React state). With reduced motion nothing drifts and every
 * progress element is shown in its finished state.
 */
export function ScrollFx() {
  const bar = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const par = [...document.querySelectorAll<HTMLElement>("[data-par],[data-parx]")];
    const prog = [...document.querySelectorAll<HTMLElement>("[data-prog]")];
    const light = (el: HTMLElement, p: number) => {
      el.style.setProperty("--p", p.toFixed(3));
      el.querySelectorAll<HTMLElement>("[data-at]").forEach((c) => c.classList.toggle("lit", p >= parseFloat(c.dataset.at || "0")));
    };
    prog.forEach((el) => el.classList.add("fx"));

    let ticking = false;
    const run = () => {
      const y = scrollY, vh = innerHeight, max = document.documentElement.scrollHeight - vh;
      if (bar.current) bar.current.style.transform = `scaleX(${max > 0 ? clamp(y / max, 0, 1) : 0})`;
      if (reduce) {
        prog.forEach((el) => light(el, 1));
        return;
      }
      for (const el of par) {
        const r = (el.parentElement ?? el).getBoundingClientRect();
        if (r.bottom < -300 || r.top > vh + 300) continue;
        const d = r.top + r.height / 2 - vh / 2;
        const sy = parseFloat(el.dataset.par || "0"), sx = parseFloat(el.dataset.parx || "0");
        el.style.transform = `translate3d(${(-d * sx).toFixed(1)}px,${(-d * sy).toFixed(1)}px,0)`;
      }
      for (const el of prog) {
        const r = el.getBoundingClientRect();
        light(el, clamp((vh * 0.8 - r.top) / (r.height * 0.9), 0, 1));
      }
    };
    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        ticking = false;
        run();
      });
    };
    run();
    addEventListener("scroll", onScroll, { passive: true });
    addEventListener("resize", onScroll);
    return () => {
      removeEventListener("scroll", onScroll);
      removeEventListener("resize", onScroll);
    };
  }, []);

  return <div className="progress" ref={bar} aria-hidden="true" />;
}
