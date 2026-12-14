"use client";

import { useEffect, useId, useState, type FormEvent } from "react";
import { parseRecoveryKey } from "@/lib/fern/passwords/crypto";
import { PwIcon, SECRET_FIELD } from "./entry-sheet";

/** True when the text is a whole, well-formed recovery key. The parsed bytes are wiped straight away. */
function isWholeKey(text: string): boolean {
  const bytes = parseRecoveryKey(text);
  bytes?.fill(0);
  return bytes !== null;
}

/**
 * Shows a new recovery key and saves nothing until the person types or pastes the whole key back.
 * `onConfirm` returns a message to show, or null once the key has been saved.
 */
export function RecoveryKeyStep({ recoveryKey, intro, action, onConfirm, onCancel, live, watch }: {
  recoveryKey: string;
  intro: string;
  action: string;
  /** False once the idle deadline has passed (the page then wipes this screen). Checked before every copy and print. */
  live: () => boolean;
  /** Call before an await; the returned check is false once the page has locked since. */
  watch: () => () => boolean;
  onConfirm: (typed: string) => Promise<string | null>;
  onCancel: () => void;
}) {
  const uid = useId();
  const [typed, setTyped] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const length = typed.replace(/[\s-]/g, "").length;
  const whole = isWholeKey(typed);
  const typo = !whole && length >= 36;
  const hint = error || (typo ? "That key has a typo. Check each group against the key above." : "Type or paste the whole key, all 9 groups.");

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  // Printing shows only the key card (see html[data-pw-print] in fern.css).
  useEffect(() => () => { delete document.documentElement.dataset.pwPrint; }, []);
  const print = () => {
    if (!live()) return;
    const root = document.documentElement;
    const done = () => { delete root.dataset.pwPrint; window.removeEventListener("afterprint", done); };
    root.dataset.pwPrint = "";
    window.addEventListener("afterprint", done);
    window.print();
  };
  const copy = async () => {
    if (!live()) return;
    const still = watch();
    try {
      // Once started, a clipboard write cannot be called back; the check after it only stops this screen reacting.
      await navigator.clipboard.writeText(recoveryKey);
      if (still()) setCopied(true);
    } catch {
      if (still()) setError("Could not copy. Select the key and copy it, or print it.");
    }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!whole) return setError(typo ? "That key has a typo. Check each group against the key above." : "Type or paste the whole key, all 9 groups.");
    setBusy(true);
    setError("");
    const problem = await onConfirm(typed);
    if (problem) {
      setError(problem);
      setBusy(false);
    }
  };

  return (
    <form className="pw-key" onSubmit={submit} noValidate autoComplete="off">
      <p className="pw-gate-s">{intro}</p>
      <div className="pw-key-card">
        <p className="pw-key-l" id={uid + "-k"}>Your recovery key</p>
        {/* The real text, dashes included, so selecting, copying and screen readers get the whole key.
            Line breaks are only allowed after a dash. */}
        <p className="pw-key-v" aria-labelledby={uid + "-k"}>
          {recoveryKey.split("-").map((group, i, all) => (
            <span key={i}>{group}{i < all.length - 1 && <>-<wbr /></>}</span>
          ))}
        </p>
        <p className="pw-key-print">Fern Passwords recovery key. Keep it somewhere safe and offline.</p>
      </div>
      <div className="pw-key-acts">
        <button type="button" className="pw-btn" onClick={() => void copy()}>
          <PwIcon n={copied ? "check" : "copy"} />{copied ? "Copied" : "Copy"}
        </button>
        <button type="button" className="pw-btn" onClick={print}><PwIcon n="print" />Print</button>
      </div>
      <p className="pw-warn" role="note">
        <PwIcon n="alert" />
        <span>Lose both the password and this key and your saved passwords are gone. Fern cannot restore them.</span>
      </p>
      <div className="vault-field">
        <label htmlFor={uid + "-t"}>Type or paste the whole key to confirm you saved it</label>
        <input
          id={uid + "-t"} className="vault-text pw-mono" value={typed} {...SECRET_FIELD} autoCapitalize="characters" inputMode="text"
          placeholder="XXXX-XXXX-XXXX-…" aria-invalid={!!error || typo} aria-describedby={uid + "-h"}
          onChange={(e) => { setTyped(e.target.value); setError(""); }}
        />
        <p className={"vault-field-hint" + (error || typo ? " err" : "")} id={uid + "-h"} role={error ? "alert" : undefined}>{hint}</p>
      </div>
      <div className="vault-sheet-act pw-acts">
        <button type="button" className="vault-ghost" onClick={onCancel} disabled={busy}>Cancel</button>
        <button type="submit" className="vault-primary" disabled={!whole || busy}>{busy ? "Saving" : action}</button>
      </div>
    </form>
  );
}
