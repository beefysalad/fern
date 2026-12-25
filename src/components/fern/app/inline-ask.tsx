"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { parseAmountInput } from "@/lib/fern/money-input";

/** A question that opens in the page, under the row it is about. Escape closes it and focus goes back to the button that opened it. */
export function InlineAsk({ label, onCancel, onSubmit, children }: { label: string; onCancel: () => void; onSubmit?: () => void; children: (cancel: () => void) => ReactNode }) {
  // Read while rendering for the first time: a field inside takes focus as soon as this is on screen.
  const [opener] = useState(() => (typeof document === "undefined" ? null : document.activeElement));
  const cancel = () => { onCancel(); if (opener instanceof HTMLElement) opener.focus(); };
  return (
    <form
      className="mn-ask" role="group" aria-label={label} noValidate
      onSubmit={(e: FormEvent) => { e.preventDefault(); onSubmit?.(); }}
      onKeyDown={(e) => { 
        if (e.key !== "Escape") return;
        // React listens on the document here, so only this keeps the bell's own Escape, on the same document, from closing the panel too.
        e.nativeEvent.stopImmediatePropagation();
        cancel();
       }}
    >
      {children(cancel)}
    </form>
  );
}

/** Asks what was paid, for a bill whose amount changes each time. Starts from the last amount. */
export function PayAmount({ name, amount, onPay, onCancel }: { name: string; amount: number; onPay: (amountCents: number) => void; onCancel: () => void }) {
  const [value, setValue] = useState(amount.toFixed(2));
  const [error, setError] = useState("");
  const submit = () => {
    const cents = parseAmountInput(value);
    if (cents === null) return setError("Enter an amount like 1200 or 1,200.50.");
    onPay(cents);
  };
  return (
    <InlineAsk label={`How much did you pay for ${name}?`} onCancel={onCancel} onSubmit={submit}>
      {(cancel) => (
        <>
          <p>How much did you pay?{error ? <small className="bad" role="alert">{error}</small> : <small>The next bill starts from this amount.</small>}</p>
          <label className="mn-in">
            <span aria-hidden="true">₱</span>
            <input autoFocus inputMode="decimal" aria-label="Amount paid" aria-invalid={!!error} value={value} onFocus={(e) => e.target.select()} onChange={(e) => { setValue(e.target.value); setError(""); }} />
          </label>
          <button type="submit" className="btn btn-a btn-sm">Mark paid</button>
          <button type="button" className="btn btn-s btn-sm" onClick={cancel}>Cancel</button>
        </>
      )}
    </InlineAsk>
  );
}
