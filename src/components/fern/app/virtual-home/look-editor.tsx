"use client";

import { useEffect, useRef } from "react";
import { sameLook, USUAL_LOOK, type HomeLook } from "@/lib/fern/home-look";
import { CLOTHES, Colors, HAIR, Preview, SKIN, Style, type Sheet } from "./look-controls";

/** Next to the room, so you see every change on your character at once. Nothing is kept until you save. */
export function LookEditor({ look, sheet, saving, first, onChange, onSave, onCancel }: {
  look: HomeLook; sheet: Sheet; saving: boolean; /** Nobody chose this character yet. */ first: boolean; onChange: (change: Partial<HomeLook>) => void; onSave: (byMouse: boolean) => void; onCancel: (byMouse: boolean) => void;
}) {
  const box = useRef<HTMLElement>(null);
  useEffect(() => box.current?.focus({ preventScroll: true }), []);
  const own = { look, onChange };
  return (
    <section ref={box} className="vh-look" tabIndex={-1} aria-label="Your character" onKeyDown={(e) => { if (e.key === "Escape") onCancel(false); }}>
      <h2>{first ? "Choose your character" : "Your character"}</h2>
      {first && <p>This is you in Virtual Home. You can change it any time.</p>}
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
        <button type="button" className="btn btn-s btn-sm" disabled={saving} onClick={(e) => onCancel(e.detail > 0)}>{first ? "Not now" : "Cancel"}</button>
        {!sameLook(look, USUAL_LOOK) && <button type="button" className="btn btn-s btn-sm" disabled={saving} onClick={() => onChange(USUAL_LOOK)}>Reset</button>}
      </div>
    </section>
  );
}
