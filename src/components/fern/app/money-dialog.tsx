"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { CAT } from "@/lib/fern/data";
import { BRANDS, findBrand } from "@/lib/fern/brands";
import { expenseCategories, parseAmountInput, type BillInput, type SubscriptionInput } from "@/lib/fern/money-input";
import { renewalToSave, REPEAT_LABEL, type Commitment } from "@/lib/fern/money-ui";
import type { Category } from "@/lib/fern/types";
import { Icon } from "../icon";
import { BrandMark } from "../brand-mark";
import { useMoney } from "../hooks/money";
import { useModal, useOpener } from "../hooks/modal";
import { useFern } from "../store";
import { addDays } from "@/lib/fern/dates";
import { useReminderRules } from "../hooks/reminders";
import { RemindField } from "../remind-field";
import { inPopup } from "@/lib/fern/fields";
import { DateChoice } from "../fields";
import { normalizeSetting, rulesToSetting, type ReminderSetting } from "@/lib/fern/reminders";

type Kind = "bill" | "renewal";
const label = (c: string) => c[0] + c.slice(1).toLowerCase();

/** Adds a bill or subscription, or edits `item`. Mirrors the New task dialog so the two feel like one app. */
type DialogProps = { item: Commitment | null; onClose: () => void; onRemove: (item: Commitment) => void };
export function MoneyDialog({ open, today, item, onClose, onRemove }: { open: boolean; today: string | null } & DialogProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !inPopup(e) && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  // Rendered at the top of the document: the page animates with a transform, which would otherwise trap the full-screen scrim inside the page.
  return createPortal(
    <div className={"scrim" + (open ? " open" : "")} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      {open && today && <DialogBody key={item?.key ?? "new"} today={today} item={item} onClose={onClose} onRemove={onRemove} />}
    </div>,
    document.body,
  );
}

const HINT = {
  once: "A one-time bill. Paying it finishes it.",
  same: "When you mark it paid, the next bill is added with the same reminders.",
  varies: "Good for credit cards and utilities. Fern asks what you paid, then adds the next bill.",
};

function DialogBody({ today, item, onClose, onRemove }: { today: string } & DialogProps) {
  const box = useRef<HTMLFormElement>(null);
  useModal(box, true, useOpener()); // mounted only while open; its field takes focus as it mounts
  const { money, addBill, addSubscription, editBill, editSubscription } = useMoney();
  const { toast } = useFern();
  const { saveFor, rulesFor, loaded } = useReminderRules();
  // What is being edited, as it was when the dialog opened. Undo goes back to exactly this.
  const [oldBill] = useState(() => (item?.kind === "bill" ? money.bills.find((b) => b.id === item.id) : undefined));
  const [oldSub] = useState(() => (item?.kind === "renewal" ? money.subs.find((s) => s.id === item.id) : undefined));
  const old = oldBill ?? oldSub;
  const target = item?.kind === "bill" ? "BILL" : "SUBSCRIPTION";
  // A nudge is on by default for money, since a late bill costs something: the day before when there is time, otherwise the day itself.
  const [remind, setRemind] = useState<ReminderSetting>(() => (item ? rulesToSetting(rulesFor(target, item.id)) : { leads: [0], atMinutes: 540 }));
  const [remindTouched, setRemindTouched] = useState(false);
  const savedRemind = JSON.stringify(item ? rulesToSetting(rulesFor(target, item.id)) : null);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- show reminders that loaded or changed after the dialog opened
    if (loaded && item && !remindTouched) setRemind(JSON.parse(savedRemind) as ReminderSetting);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the saved reminders change, never over the person's own choice
  }, [loaded, savedRemind]);
  const [kind, setKind] = useState<Kind>(item?.kind ?? "renewal");
  const [name, setName] = useState(old?.name ?? "");
  const [amount, setAmount] = useState(old ? old.amt.toFixed(2) : "");
  const [date, setDate] = useState(old?.ymd ?? today);
  const [category, setCategory] = useState<(typeof expenseCategories)[number]>(oldBill?.category ?? "HOUSING");
  const [repeat, setRepeat] = useState<NonNullable<BillInput["repeat"]>>(oldBill?.repeat ?? "MONTHLY");
  const [varies, setVaries] = useState(oldBill?.varies ?? false);
  const [interval, setInterval] = useState<"MONTHLY" | "YEARLY">(oldSub?.interval ?? "MONTHLY");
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
    const bill: BillInput = { name, category, amountCents, dueDate: date, repeat, amountVaries: varies };
    const sub: SubscriptionInput = { name, amountCents, renewsOn: renewalToSave(oldSub, date, interval), interval };
    if (item) await saveEdit(bill, sub);
    else {
      const id = isBill ? await addBill(bill) : await addSubscription(sub);
      if (id && remind.leads.length) await saveFor(isBill ? "BILL" : "SUBSCRIPTION", id, normalizeSetting(remind, true), true);
      if (id) onClose();
    }
    setBusy(false);
  };

  const saveEdit = async (bill: BillInput, sub: SubscriptionInput) => {
    const id = item!.id;
    if (!(oldBill ? await editBill(id, bill) : await editSubscription(id, sub))) return;
    const before = rulesToSetting(rulesFor(target, id));
    const remindSaved = !remindTouched || (await saveFor(target, id, normalizeSetting(remind, true), true));
    const undo = async () => {
      toast("Undoing…"); // takes the button away, so it cannot run twice
      const back = oldBill
        ? await editBill(id, { name: oldBill.name, category: oldBill.category, amountCents: oldBill.amountCents, dueDate: oldBill.ymd, repeat: oldBill.repeat, amountVaries: oldBill.varies }, oldBill.anchorDay ?? undefined)
        : await editSubscription(id, { name: oldSub!.name, amountCents: oldSub!.amountCents, renewsOn: oldSub!.renewsOn, interval: oldSub!.interval });
      if (back && (!remindTouched || (await saveFor(target, id, normalizeSetting(before, true), true)))) toast("Changes undone");
    };
    onClose();
    // When the reminder could not be saved, that message stays on screen instead.
    if (remindSaved) toast("Changes saved", () => void undo());
  };

  return (
    <form className="dlg ntask mn-dlg" role="dialog" aria-modal="true" ref={box} aria-label={item ? `Edit ${item.name}` : "Add a bill or subscription"} onSubmit={submit} noValidate>
      <div className="mn-titlebox">
        <BrandMark name={name || "?"} size={40} />
        <input
          className="nt-title"
          autoFocus
          autoComplete="off"
          value={name}
          maxLength={200}
          onChange={(e) => { setName(e.target.value); setError(""); }}
          placeholder={isBill ? "Electricity, rent, credit card…" : "Netflix, Spotify, or type your own"}
          aria-label="Name"
        />
      </div>
      {!isBill && !item && (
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
        {!item && (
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
        )}
        <div className="nt-row">
          <label className="nt-k" htmlFor="mnAmount"><Icon n="money" />Amount</label>
          <div className="nt-v">
            <span className="mn-peso" aria-hidden="true">₱</span>
            <input id="mnAmount" ref={amountRef} className="mn-amtin" inputMode="decimal" placeholder="0.00" value={amount} onChange={(e) => { setAmount(e.target.value); setError(""); }} />
          </div>
        </div>
        <div className="nt-row">
          <label className="nt-k" htmlFor="mnDate"><Icon n="cal" />{isBill ? "Due on" : "Renews on"}</label>
          <div className="nt-v"><DateChoice id="mnDate" value={date} onChange={(v) => { setDate(v); if (!item && !remindTouched) setRemind((r) => ({ ...r, leads: v > addDays(today, 1) ? [1440] : [0] })); }} /></div>
        </div>
        <RemindField idPrefix="mnRemind" value={remind} onChange={(v) => { setRemind(v); setRemindTouched(true); }} ymd={date || null} minutes={null} disabled={!!item && !loaded} />
        {isBill && (
          <>
            <Pills id="mnRepeat" icon="repeat" title="Repeats" value={repeat} onChange={setRepeat} options={[["NONE", REPEAT_LABEL.NONE], ["MONTHLY", REPEAT_LABEL.MONTHLY], ["YEARLY", REPEAT_LABEL.YEARLY]]} />
            {repeat !== "NONE" && <Pills id="mnVaries" icon="money" title="Each time" value={varies ? "varies" : "same"} onChange={(v) => setVaries(v === "varies")} options={[["same", "Same amount"], ["varies", "Amount changes"]]} />}
            <p className="rm-prev" aria-live="polite">{HINT[repeat === "NONE" ? "once" : varies ? "varies" : "same"]}</p>
          </>
        )}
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
          <Pills id="mnEvery" icon="repeat" title="Repeats" value={interval} onChange={setInterval} options={[["MONTHLY", REPEAT_LABEL.MONTHLY], ["YEARLY", REPEAT_LABEL.YEARLY]]} />
        )}
      </div>
      <div className="dact">
        {item && <button type="button" className="btn btn-s btn-sm del" onClick={() => { onClose(); setTimeout(() => onRemove(item)); /* once focus is back on the row: a question may open there and take it */ }}>Remove</button>}
        <span className="mn-err" role="alert">{error}</span>
        <button type="button" className="btn btn-s btn-sm" onClick={onClose}>Cancel</button>
        <button type="submit" className="btn btn-a btn-sm" disabled={busy}>{item ? "Save" : isBill ? "Add bill" : "Add subscription"}</button>
      </div>
    </form>
  );
}

function Pills<T extends string>({ id, icon, title, value, onChange, options }: { id: string; icon: "repeat" | "money"; title: string; value: T; onChange: (v: T) => void; options: [T, string][] }) {
  return (
    <div className="nt-row">
      <span className="nt-k" id={id}><Icon n={icon} />{title}</span>
      <div className="nt-v lp-row" role="radiogroup" aria-labelledby={id}>
        {options.map(([v, text]) => (
          <label key={v} className={"lp" + (value === v ? " on" : "")}>
            <input type="radio" name={id} checked={value === v} onChange={() => onChange(v)} />
            {text}
          </label>
        ))}
      </div>
    </div>
  );
}
