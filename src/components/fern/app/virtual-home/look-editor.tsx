"use client";

import { useEffect, useRef, type CSSProperties } from "react";
import { CLOTHES_COLORS, HAIR_COLORS, sameLook, SKINS, STYLES, USUAL_LOOK, type HomeLook, type Tint } from "@/lib/fern/home-look";
import { Icon } from "../../icon";

type Sheet = HTMLImageElement | HTMLCanvasElement | null;

/** The character from the front, the side and the back. */
function Preview({ sheet }: { sheet: Sheet }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = canvas.current!.getContext("2d")!;
    c.clearRect(0, 0, 64, 32);
    if (sheet) [0, 2, 1].forEach((row, i) => c.drawImage(sheet, 16, row * 32, 16, 32, 4 + i * 20, 0, 16, 32));
  }, [sheet]);
  return <canvas ref={canvas} className="vh-look-you" width={64} height={32} role="img" aria-label="Your character from the front, the side and the back" />;
}

/** One style at a time, with arrows to the ones before and after it. */
function Style<K extends keyof typeof STYLES>({ label, field, look, onChange }: { label: string; field: K; look: HomeLook; onChange: (change: Partial<HomeLook>) => void }) {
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
const HAIR = swatches(HAIR_COLORS), CLOTHES = swatches(CLOTHES_COLORS), SKIN = Object.entries(SKINS).map(([key, [name, color]]) => ({ key, name, color }));

function Colors({ label, field, options, look, onChange }: { label: string; field: "skin" | "hairColor" | "topColor" | "jacketColor" | "pantsColor"; options: typeof HAIR; look: HomeLook; onChange: (change: Partial<HomeLook>) => void }) {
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

/** Next to the room, so you see every change on your character at once. Nothing is kept until you save. */
export function LookEditor({ look, sheet, saving, onChange, onSave, onCancel }: {
  look: HomeLook; sheet: Sheet; saving: boolean; onChange: (change: Partial<HomeLook>) => void; onSave: (byMouse: boolean) => void; onCancel: (byMouse: boolean) => void;
}) {
  const box = useRef<HTMLElement>(null);
  useEffect(() => box.current?.focus({ preventScroll: true }), []);
  const own = { look, onChange };
  return (
    <section ref={box} className="vh-look" tabIndex={-1} aria-label="Your character" onKeyDown={(e) => { if (e.key === "Escape") onCancel(false); }}>
      <h2>Your character</h2>
      <Preview sheet={sheet} />
      <Style label="Body" field="body" {...own} />
      <Colors label="Skin" field="skin" options={SKIN} {...own} />
      <Style label="Hair" field="hair" {...own} />
      {look.hair !== "none" && <Colors label="Hair color" field="hairColor" options={HAIR} {...own} />}
      <Style label="Top" field="top" {...own} />
      <Colors label="Top color" field="topColor" options={CLOTHES} {...own} />
      <Style label="Jacket" field="jacket" {...own} />
      {look.jacket !== "none" && <Colors label="Jacket color" field="jacketColor" options={CLOTHES} {...own} />}
      <Style label="Bottoms" field="pants" {...own} />
      <Colors label="Bottoms color" field="pantsColor" options={CLOTHES} {...own} />
      <Style label="Glasses" field="glasses" {...own} />
      <Style label="Pet" field="pet" {...own} />
      <p className="vh-credit">
        Characters by <a href="https://github.com/pixel-agents-hq/pixel-agents" target="_blank" rel="noopener noreferrer">Pixel Agents</a> (MIT), based on <a href="https://jik-a-4.itch.io/metrocity-free-topdown-character-pack" target="_blank" rel="noopener noreferrer">MetroCity</a>
      </p>
      <div className="vh-acts">
        <button type="button" className="btn btn-a btn-sm" disabled={saving} onClick={(e) => onSave(e.detail > 0)}>Save</button>
        <button type="button" className="btn btn-s btn-sm" disabled={saving} onClick={(e) => onCancel(e.detail > 0)}>Cancel</button>
        {!sameLook(look, USUAL_LOOK) && <button type="button" className="btn btn-s btn-sm" disabled={saving} onClick={() => onChange(USUAL_LOOK)}>Reset</button>}
      </div>
    </section>
  );
}
