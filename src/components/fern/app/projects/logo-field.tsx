"use client";

import { useRef, type ReactNode, type RefObject } from "react";
import { LOGO } from "@/lib/fern/logo";

/** Picks, replaces or removes a logo. Nothing is sent from here: the form does that when it is saved. */
export function LogoField({ id, badge, has, note, problem, disabled, working, opener, onFile, onRemove }: {
  id: string; badge: ReactNode; /** Whether a logo is showing. */ has: boolean; note: string; problem: string; disabled: boolean;
  /** While a picture is being made small. */ working: boolean; opener: RefObject<HTMLButtonElement | null>; onFile: (file: File) => void; onRemove: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="vault-field" role="group" aria-labelledby={id} aria-describedby={id + "-note"}>
      <span className="pj-logo-l" id={id}>Logo <i>Optional</i></span>
      <div className="pj-logo">
        {badge}
        <button ref={opener} type="button" className="btn btn-s" disabled={disabled} aria-disabled={working || undefined} onClick={() => { if (!working) input.current?.click(); }}>{has ? "Replace" : "Upload logo"}</button>
        {has && <button type="button" className="btn btn-s" disabled={disabled || working} onClick={() => { onRemove(); opener.current?.focus(); }}>Remove</button>}
        <input
          ref={input} type="file" accept={LOGO.types.join(",")} hidden tabIndex={-1} aria-hidden="true"
          onChange={(e) => {
            const file = e.target.files?.[0];
            // Emptied, so that picking the same file again counts as a change.
            e.target.value = "";
            if (file) onFile(file);
          }}
        />
      </div>
      <p className={"vault-field-hint" + (problem ? " err" : "")} id={id + "-note"} aria-live="polite">{problem || note}</p>
    </div>
  );
}
