"use client";

import { useRef, type ReactNode, type RefObject } from "react";
import { LOGO, pickProblem } from "@/lib/fern/logo";
import { shrinkImage, type SmallImage } from "@/lib/fern/shrink-image";

/** Picks, replaces or removes a logo. Nothing is sent from here: the form does that when it is saved. */
export function LogoField({ id, badge, has, note, problem, disabled, opener, onPick, onProblem, onWorking }: {
  id: string; badge: ReactNode; /** Whether a logo is showing. */ has: boolean; note: string; problem: string; disabled: boolean;
  opener: RefObject<HTMLButtonElement | null>;
  onPick: (image: SmallImage | null) => void; onProblem: (problem: string) => void; onWorking: (working: boolean) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const take = async (file: File) => {
    const wrong = pickProblem(file);
    if (wrong) return onProblem(wrong);
    onWorking(true);
    try {
      onPick(await shrinkImage(file));
    } catch {
      onProblem("That image could not be read. Try another one.");
    } finally {
      onWorking(false);
    }
  };
  return (
    <div className="vault-field" role="group" aria-labelledby={id} aria-describedby={id + "-note"}>
      <span className="pj-logo-l" id={id}>Logo <i>Optional</i></span>
      <div className="pj-logo">
        {badge}
        <button ref={opener} type="button" className="btn btn-s" disabled={disabled} onClick={() => input.current?.click()}>{has ? "Replace" : "Upload logo"}</button>
        {has && <button type="button" className="btn btn-s" disabled={disabled} onClick={() => { onPick(null); opener.current?.focus(); }}>Remove</button>}
        <input
          ref={input} type="file" accept={LOGO.types.join(",")} hidden tabIndex={-1} aria-hidden="true"
          onChange={(e) => {
            const file = e.target.files?.[0];
            // Emptied, so that picking the same file again counts as a change.
            e.target.value = "";
            if (file) void take(file);
          }}
        />
      </div>
      <p className={"vault-field-hint" + (problem ? " err" : "")} id={id + "-note"} aria-live="polite">{problem || note}</p>
    </div>
  );
}
