"use client";

/** The controls to dress your character, for Virtual Home and for onboarding. */
import { useEffect, useRef, type CSSProperties } from "react";
import { CLOTHES_COLORS, HAIR_COLORS, SKINS, STYLES, type HomeLook, type Tint } from "@/lib/fern/home-look";
import { Icon } from "../../icon";

export type Sheet = HTMLImageElement | HTMLCanvasElement | null;

/** The character from the front, the side and the back. */
export function Preview({ sheet }: { sheet: Sheet }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = canvas.current!.getContext("2d")!;
    c.clearRect(0, 0, 64, 32);
    if (sheet) [0, 2, 1].forEach((row, i) => c.drawImage(sheet, 16, row * 32, 16, 32, 4 + i * 20, 0, 16, 32));
  }, [sheet]);
  return <canvas ref={canvas} className="vh-look-you" width={64} height={32} role="img" aria-label="Your character from the front, the side and the back" />;
}

/** One style at a time, with arrows to the ones before and after it. */
export function Style<K extends keyof typeof STYLES>({ label, field, look, onChange }: { label: string; field: K; look: HomeLook; onChange: (change: Partial<HomeLook>) => void }) {
  const names: Record<string, string> = STYLES[field], all = Object.keys(names);
  const go = (by: number) => onChange({ [field]: all[(all.indexOf(look[field]) + by + all.length) % all.length] });
  return (
    <div className="vh-style" role="group" aria-label={label}>
      <span>{label}</span>
      <button type="button" className="icon-btn" aria-label={`Previous ${label.toLowerCase()}`} onClick={() => go(-1)}><Icon n="chevl" /></button>
      <b aria-live="polite">{names[look[field]]}</b>
      <button type="button" className="icon-btn" aria-label={`Next ${label.toLowerCase()}`} onClick={() => go(1)}><Icon n="chevr" /></button>
    </div>
  );
}

const shown = ({ h, s, b }: Tint) => `hsl(${h} ${s}% ${Math.max(10, Math.min(94, 52 + b / 2))}%)`;
const swatches = (all: Record<string, Tint & { name: string }>) => Object.entries(all).map(([key, tint]) => ({ key, name: tint.name, color: shown(tint) }));
export const HAIR = swatches(HAIR_COLORS), CLOTHES = swatches(CLOTHES_COLORS), SKIN = Object.entries(SKINS).map(([key, [name, color]]) => ({ key, name, color }));

export function Colors({ label, field, options, look, onChange }: { label: string; field: "skin" | "hairColor" | "topColor" | "jacketColor" | "pantsColor"; options: typeof HAIR; look: HomeLook; onChange: (change: Partial<HomeLook>) => void }) {
  return (
    <div className="vh-colors" role="radiogroup" aria-label={label}>
      {options.map(({ key, name, color }) => (
        <label key={key} title={name} style={{ "--c": color } as CSSProperties}>
          <input type="radio" name={`vh-${field}`} aria-label={name} checked={look[field] === key} onChange={() => onChange({ [field]: key })} />
        </label>
      ))}
    </div>
  );
}
