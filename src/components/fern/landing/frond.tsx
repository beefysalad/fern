import type { CSSProperties } from "react";

/* The fern drawn on the About page: one stem, paired leaflets, and a coil at the tip. Pure geometry,
   so it renders the same on the server and the client. Colours come from CSS (.fr-*), so it follows the theme. */

const f1 = (n: number) => n.toFixed(1);
const stemPt = (t: number): [number, number] => [200 + 34 * Math.sin(t * Math.PI * 0.85), 500 - t * 340];
const stemAng = (t: number) => Math.atan2(-340, 34 * 0.85 * Math.PI * Math.cos(t * Math.PI * 0.85));

type Leaf = { x: number; y: number; deg: number; d: string; vein: string; tip: [number, number]; pair: number; side: -1 | 1 };

const leaf = (L: number) => {
  const w = L * 0.2;
  return {
    d: `M0 0C${f1(L * 0.25)} ${f1(-w)} ${f1(L * 0.75)} ${f1(-w)} ${f1(L)} 0C${f1(L * 0.75)} ${f1(w)} ${f1(L * 0.25)} ${f1(w)} 0 0Z`,
    vein: `M2 0L${f1(L * 0.88)} 0`,
  };
};

const LEAVES: Leaf[] = [];
for (let k = 0; k < 9; k++) {
  for (const side of [-1, 1] as const) {
    const t = 0.1 + 0.09 * k + (side === 1 ? 0.045 : 0);
    if (t > 0.93) continue;
    const [x, y] = stemPt(t);
    const a = stemAng(t) + side * ((62 - 22 * t) * Math.PI) / 180;
    const L = 36 + 100 * Math.pow(1 - t, 1.1);
    LEAVES.push({ x, y, deg: (a * 180) / Math.PI, ...leaf(L), tip: [x + L * Math.cos(a), y + L * Math.sin(a)], pair: k, side });
  }
}

const STEM = "M" + Array.from({ length: 61 }, (_, i) => stemPt(i / 60).map(f1).join(" ")).join(" L");

const spiral = (cx: number, cy: number, R: number, turns: number, full = turns, n = 90) =>
  "M" + Array.from({ length: n + 1 }, (_, i) => {
    const u = i / n, th = -u * turns * 2 * Math.PI, r = R * (1 - u * 0.84 * (turns / full));
    return `${f1(cx + r * Math.cos(th))} ${f1(cy + r * Math.sin(th))}`;
  }).join(" L");

const [TX, TY] = stemPt(1);
const COIL = spiral(TX - 30, TY, 30, 2.1);

/** Labels that float beside the leaflets; each drifts at its own depth as the page scrolls. */
const TAGS: { pair: number; side: -1 | 1; label: string; depth: number }[] = [
  { pair: 1, side: -1, label: "calendar", depth: 0.1 },
  { pair: 4, side: -1, label: "money", depth: 0.05 },
  { pair: 7, side: -1, label: "today", depth: 0.14 },
  { pair: 2, side: 1, label: "tasks", depth: 0.07 },
  { pair: 5, side: 1, label: "habits", depth: 0.13 },
  { pair: 8, side: 1, label: "pages", depth: 0.04 },
];
const VB = { x: 50, y: 90, w: 320, h: 430 };

export function Frond() {
  return (
    <div className="fr" data-par="0.04">
      <svg viewBox={`${VB.x} ${VB.y} ${VB.w} ${VB.h}`} aria-hidden="true">
        {LEAVES.map((l, i) => (
          <g key={i} transform={`translate(${f1(l.x)} ${f1(l.y)}) rotate(${f1(l.deg)})`}>
            <g className="fr-leaf" style={{ "--i": i } as CSSProperties}>
              <path className="fr-shape" d={l.d} />
              <path className="fr-vein" d={l.vein} />
            </g>
          </g>
        ))}
        <path className="fr-stem fr-draw" pathLength={1} d={STEM} />
        <path className="fr-stem fr-draw fr-coil" pathLength={1} d={COIL} />
      </svg>
      {TAGS.map((t, i) => {
        const l = LEAVES.find((v) => v.pair === t.pair && v.side === t.side)!;
        return (
          <span key={t.label} className="fr-tag" style={{ left: `${f1(((l.tip[0] - VB.x) / VB.w) * 100)}%`, top: `${f1(((l.tip[1] - VB.y) / VB.h) * 100)}%`, "--i": i } as CSSProperties}>
            <span data-par={t.depth}>{t.label}</span>
          </span>
        );
      })}
    </div>
  );
}

/** Four small ferns, from a tight coil to an open frond. They draw in one after another as the section enters. */
const STAGES: { turns: number; pairs: number; label: string }[] = [
  { turns: 2.2, pairs: 0, label: "coiled" },
  { turns: 1.5, pairs: 2, label: "waking" },
  { turns: 0.9, pairs: 4, label: "opening" },
  { turns: 0.35, pairs: 6, label: "open" },
];

export function Unfurl({ Wrap }: { Wrap: (p: { i: number; children: React.ReactNode }) => React.ReactNode }) {
  return (
    <>
      {STAGES.map((s, i) => (
        <Wrap key={s.label} i={i}>
          <svg viewBox="0 0 100 130" aria-hidden="true">
            {Array.from({ length: s.pairs }, (_, j) => {
              const y = 86 + j * (52 / Math.max(s.pairs, 1)), L = 22 - j * 1.6;
              return ([-1, 1] as const).map((sd) => (
                <g key={`${j}${sd}`} transform={`translate(50 ${f1(y)}) rotate(${-90 + sd * 58})`}>
                  <path className="fr-shape" d={leaf(L).d} />
                </g>
              ));
            })}
            <path className="fr-stem st-draw" pathLength={1} d="M50 124L50 64" />
            <path className="fr-stem st-draw" pathLength={1} d={spiral(26, 64, 24, s.turns, 2.2, 60)} />
          </svg>
          <span>{s.label}</span>
        </Wrap>
      ))}
    </>
  );
}
