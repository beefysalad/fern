"use client";

import { useState } from "react";
import { posterUrl } from "@/lib/fern/vault";

type Kind = "Movie" | "Series" | "Video" | "Article";
const ITEMS: { title: string; kind: Kind; mins: number; src: string; poster?: string }[] = [
  { title: "The Social Network", kind: "Movie", mins: 120, src: "Movie · 2010", poster: "/n0ybibhJtQ5icDqTp8eRytcIHJx.jpg" },
  { title: "Severance", kind: "Series", mins: 50, src: "Series · per episode", poster: "/pPHpeI2X1qEd1CS1SeyrdhZ4qnT.jpg" },
  { title: "How Stripe builds APIs", kind: "Article", mins: 12, src: "stripe.com" },
  { title: "Inside a one-person SaaS", kind: "Video", mins: 18, src: "youtube.com" },
  { title: "Dune: Part Two", kind: "Movie", mins: 166, src: "Movie · 2024", poster: "/6izwz7rsy95ARzTR3poZ8H6c5pp.jpg" },
  { title: "The case for slow software", kind: "Article", mins: 7, src: "example.com" },
];
const FILTERS: { label: string; max: number }[] = [
  { label: "Any", max: Infinity },
  { label: "20 min", max: 20 },
  { label: "1 hour", max: 60 },
  { label: "2 hours", max: 120 },
];

/** The landing's interactive Vault preview: pick the time you have, see what fits. */
export function VaultDemo() {
  const [f, setF] = useState(2);
  const [broken, setBroken] = useState<string[]>([]);
  const max = FILTERS[f].max;
  const fit = ITEMS.filter((i) => i.mins <= max).length;
  return (
    <div className="vdemo">
      <div className="vd-chips" role="group" aria-label="Time available">
        {FILTERS.map((x, i) => (
          <button key={x.label} type="button" aria-pressed={f === i} className={"vd-chip" + (f === i ? " on" : "")} onClick={() => setF(i)}>
            {x.label}
          </button>
        ))}
      </div>
      <p className="vd-line" aria-live="polite">
        {fit} of {ITEMS.length} fit {f === 0 ? "any time" : `in ${FILTERS[f].label}`}
      </p>
      <ul className="vd-list">
        {ITEMS.map((i) => {
          const ok = i.mins <= max;
          return (
            <li key={i.title} className={"vd-row" + (ok ? "" : " off")}>
              {i.poster && !broken.includes(i.title) ? (
                // eslint-disable-next-line @next/next/no-img-element -- TMDB posters load as plain images, never through next/image (as in the app)
                <img className="vd-poster" src={posterUrl(i.poster, "w185") ?? ""} alt="" width={36} height={54} loading="lazy" onError={() => setBroken((b) => [...b, i.title])} />
              ) : (
                <span className={"vd-k k-" + i.kind.toLowerCase()}>{i.kind[0]}</span>
              )}
              <span className="vd-t">
                <b>{i.title}</b>
                <small>{i.src}</small>
              </span>
              <em>{i.mins >= 60 ? `${Math.floor(i.mins / 60)}h ${i.mins % 60 ? (i.mins % 60) + "m" : ""}`.trim() : `${i.mins}m`}</em>
            </li>
          );
        })}
      </ul>
      <p className="vd-credit">Movie and series data from TMDB</p>
    </div>
  );
}
