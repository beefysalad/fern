"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { CAT } from "@/lib/fern/data";
import { BRANDS, findBrand } from "@/lib/fern/brands";
import { expenseCategories, parseAmountInput } from "@/lib/fern/money-input";
import type { Category } from "@/lib/fern/types";
import { Icon } from "../icon";
import { BrandMark } from "../brand-mark";
import { useMoney } from "../hooks/money";
import { useModal, useOpener } from "../hooks/modal";
import { addDays } from "@/lib/fern/dates";
import { useReminderRules } from "../hooks/reminders";
import { RemindField } from "../remind-field";
import { inPopup } from "@/lib/fern/fields";
import { DateChoice } from "../fields";
import { normalizeSetting, type ReminderSetting } from "@/lib/fern/reminders";

type Kind = "bill" | "renewal";
const label = (c: string) => c[0] + c.slice(1).toLowerCase();

/** The "Add a bill or subscription" dialog. Mirrors the New task dialog so the two feel like one app. */
export function MoneyDialog({ open, today, onClose }: { open: boolean; today: string | null; onClose: () => void }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !inPopup(e) && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  // Rendered at the top of the document: the page animates with a transform, which would otherwise trap the full-screen scrim inside the page.
  return createPortal(
    <div className={"scrim" + (open ? " open" : "")} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      {open && today && <DialogBody today={today} onClose={onClose} />}
    </div>,
    document.body,
  );
}

function DialogBody({ today, onClose }: { today: string; onClose: () => void }) {
  const box = useRef<HTMLFormElement>(null);
  useModal(box, true, useOpener()); // mounted only while open; its field takes focus as it mounts
  const { addBill, addSubscription } = useMoney();
  const { saveFor } = useReminderRules();
  // A nudge is on by default for money, since a late bill costs something: the day before when there is time, otherwise the day itself.
  const [remind, setRemind] = useState<ReminderSetting>({ leads: [0], atMinutes: 540 });
  const [remindTouched, setRemindTouched] = useState(false);
  const [kind, setKind] = useState<Kind>("renewal");
  const [name, setName] = useState("");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(today);
  const [category, setCategory] = useState<(typeof expenseCategories)[number]>("HOUSING");
  const [interval, setInterval] = useState<"MONTHLY" | "YEARLY">("MONTHLY");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const amountRef = useRef<HTMLInputElement>(null);

  const query = name.trim().toLowerCase();
  const matches = BRANDS.filter((b) => b.group !== "Accounts").filter((b) => !query || b.name.toLowerCase().includes(query) || b.aliases.some((a) => a.includes(query)));
  const chosen = findBrand(name)?.name;
  const isBill = kind === "bill";

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const amountCents = parseAmountInput(amount);
    if (!name.trim()) return setError(isBill ? "Give the bill a name." : "Pick a subscription or type its name.");
    if (amountCents === null) { amountRef.current?.focus(); return setError("Enter an amount like 1200 or 1,200.50."); }
    if (!date) return setError("Pick a date.");
    setError("");
    setBusy(true);
    const id = isBill
      ? await addBill({ name, category, amountCents, dueDate: date })
      : await addSubscription({ name, amountCents, renewsOn: date, interval });
    if (id && remind.leads.length) await saveFor(isBill ? "BILL" : "SUBSCRIPTION", id, normalizeSetting(remind, true), true);
    setBusy(false);
    if (id) onClose();
  };

  return (
    <form className="dlg ntask mn-dlg" role="dialog" aria-modal="true" ref={box} aria-label="Add a bill or subscription" onSubmit={submit} noValidate>
      <div className="mn-titlebox">
        <BrandMark name={name || "?"} size={40} />
        <input
          className="nt-title"
          autoFocus
          autoComplete="off"
          value={name}
          maxLength={200}
          onChange={(e) => { setName(e.target.value); setError(""); }}
          placeholder={isBill ? "Electricity, rent, insurance…" : "Netflix, Spotify, or type your own"}
          aria-label="Name"
        />
      </div>
      {!isBill && (
        <div className="mn-pickwrap"><div className="mn-pick" role="group" aria-label="Popular subscriptions">
          {matches.map((b) => (
            <button
              type="button"
              key={b.name}
              aria-pressed={chosen === b.name && query === b.name.toLowerCase()}
              onClick={() => { setName(b.name); setError(""); amountRef.current?.focus(); }}
            >
              <BrandMark name={b.name} size={28} />
              <span>{b.name}</span>
            </button>
          ))}
        </div>
          <p>{matches.length ? "Not listed? Type its name above and it gets a letter tile." : `Not in the list. It will be added as ${name.trim()} with a letter tile.`}</p>
        </div>
      )}
      <div className="nt-props">
        <div className="nt-row">
          <span className="nt-k" id="mnKind"><Icon n="menu" />Type</span>
          <div className="nt-v lp-row" role="radiogroup" aria-labelledby="mnKind">
            {([["renewal", "Subscription"], ["bill", "Bill"]] as const).map(([v, text]) => (
              <label key={v} className={"lp" + (kind === v ? " on" : "")}>
                <input type="radio" name="mnKind" checked={kind === v} onChange={() => setKind(v)} />
                {text}
              </label>
            ))}
          </div>
        </div>
        <div className="nt-row">
          <label className="nt-k" htmlFor="mnAmount"><Icon n="money" />Amount</label>
          <div className="nt-v">
            <span className="mn-peso" aria-hidden="true">₱</span>
            <input id="mnAmount" ref={amountRef} className="mn-amtin" inputMode="decimal" placeholder="0.00" value={amount} onChange={(e) => { setAmount(e.target.value); setError(""); }} />
          </div>
        </div>
        <div className="nt-row">
          <label className="nt-k" htmlFor="mnDate"><Icon n="cal" />{isBill ? "Due on" : "Renews on"}</label>
          <div className="nt-v"><DateChoice id="mnDate" value={date} onChange={(v) => { setDate(v); if (!remindTouched) setRemind((r) => ({ ...r, leads: v > addDays(today, 1) ? [1440] : [0] })); }} /></div>
        </div>
        <RemindField idPrefix="mnRemind" value={remind} onChange={(v) => { setRemind(v); setRemindTouched(true); }} ymd={date || null} minutes={null} />
        {isBill ? (
          <div className="nt-row">
            <span className="nt-k" id="mnCat"><Icon n="tasks" />Category</span>
            <div className="nt-v lp-row" role="radiogroup" aria-labelledby="mnCat">
              {expenseCategories.map((c) => (
                <label key={c} className={"lp" + (category === c ? " on" : "")}>
                  <input type="radio" name="mnCat" checked={category === c} onChange={() => setCategory(c)} />
                  <span className="dot" style={{ background: CAT[label(c) as Category] }} />
                  {label(c)}
                </label>
              ))}
            </div>
          </div>
        ) : (
          <div className="nt-row">
            <span className="nt-k" id="mnEvery"><Icon n="repeat" />Repeats</span>
            <div className="nt-v lp-row" role="radiogroup" aria-labelledby="mnEvery">
              {([["MONTHLY", "Monthly"], ["YEARLY", "Yearly"]] as const).map(([v, text]) => (
                <label key={v} className={"lp" + (interval === v ? " on" : "")}>
                  <input type="radio" name="mnEvery" checked={interval === v} onChange={() => setInterval(v)} />
                  {text}
                </label>
              ))}
            </div>
          </div>
        )}
      </div>
      <div className="dact">
        <span className="mn-err" role="alert">{error}</span>
        <button type="button" className="btn btn-s btn-sm" onClick={onClose}>Cancel</button>
        <button type="submit" className="btn btn-a btn-sm" disabled={busy}>{isBill ? "Add bill" : "Add subscription"}</button>
      </div>
    </form>
  );
}
