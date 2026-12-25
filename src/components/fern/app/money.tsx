"use client";

import { Fragment, useEffect, useRef, useState, type CSSProperties } from "react";
import { todayIn } from "@/lib/fern/dates";
import { usd } from "@/lib/fern/utils";
import { dateLabel, dayParts, nextDue, REPEAT_LABEL, whenLabel, type Commitment } from "@/lib/fern/money-ui";
import { Icon } from "../icon";
import { BrandMark } from "../brand-mark";
import { InlineAsk, PayAmount } from "./inline-ask";
import { MoneyDialog } from "./money-dialog";
import { useAccountDay } from "../hooks/account";
import { useMoney } from "../hooks/money";
import { PageHeader } from "./shared";
import { PageIntro } from "../intro/page-intro";
import { SAMPLE_SUBSCRIPTION } from "@/lib/fern/starter";

/** Eases a number toward its target so totals glide instead of snapping. */
function useCountUp(target: number) {
  const [value, setValue] = useState(0);
  const current = useRef(0);
  useEffect(() => {
    const from = current.current, start = performance.now();
    const ms = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 700;
    let raf = requestAnimationFrame(function tick(now) {
      const t = ms ? Math.min(1, (now - start) / ms) : 1;
      current.current = from + (target - from) * (1 - Math.pow(1 - t, 3));
      setValue(current.current);
      if (t < 1) raf = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(raf);
  }, [target]);
  return value;
}

function Amount({ value }: { value: number }) {
  return <>{usd(useCountUp(value), false)}</>;
}

const stagger = (i: number) => ({ "--i": Math.min(i, 14) }) as CSSProperties;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

function Stat({ label, value, note, tone }: { label: string; value: number; note: string; tone?: "bad" }) {
  return (
    <div className={"stat mn-stat" + (tone ? " " + tone : "")}>
      <span className="lb">{label}</span>
      <div className="big"><Amount value={value} /></div>
      <small>{note}</small>
    </div>
  );
}

function Row({ c, i, leaving, onOpen, onPay, onRemove }: { c: Commitment; i: number; leaving: boolean; onOpen: () => void; onPay: () => void; onRemove: () => void }) {
  const { date, weekday } = dayParts(c.ymd);
  const late = c.days < 0;
  const when = whenLabel(c.days, c.kind === "bill" ? "Due" : "Renews");
  return (
    <div className={"mn-row" + (leaving ? " out" : "")} style={stagger(i)}>
      <div className="mn-dt">
        <b className={late ? "late" : undefined}>{date}</b>
        {/* Far enough away that the same date this year could be meant. */}
        <span>{c.days > 180 ? c.ymd.slice(0, 4) : weekday}</span>
      </div>
      <BrandMark name={c.name} />
      <div className="mn-nm">
        <button type="button" className="mn-open" onClick={onOpen} aria-label={`Edit ${c.name}`}>{c.name}</button>
        <small>{c.note}{c.repeat !== "NONE" && <> · <Icon n="repeat" />{REPEAT_LABEL[c.repeat]}</>}{c.days >= 0 && c.days < 2 ? " · " + when.toLowerCase() : ""}</small>
      </div>
      <span className={"mn-pill " + (late ? "late" : c.kind)}>{late ? when : c.kind === "bill" ? "Bill" : "Renewal"}</span>
      <span className="mn-amt">{usd(c.amt)}{c.varies && <small>last amount</small>}</span>
      <div className="mn-act">
        {c.kind === "bill" && <button className="mn-pay" onClick={onPay} aria-label={`Mark ${c.name} as paid`}>Mark paid</button>}
        <button className="mn-x" onClick={onRemove} aria-label={`Remove ${c.name}`}><Icon n="x" /></button>
      </div>
    </div>
  );
}

const PAID_SHOWN = 5;
/** The day something was paid, on the person's own clock: "today" or "Dec 9". */
const paidDay = (iso: string, today: string, timeZone: string) => {
  const ymd = todayIn(timeZone, new Date(iso));
  return ymd === today ? "today" : dateLabel(ymd, today);
};

export function MoneyView() {
  const { money, today, pay, unpay, skip, remove } = useMoney();
  const timeZone = useAccountDay().preferences.data?.timeZone ?? "UTC";
  /** What the pop-up is for: nothing, a new item, or the commitment being edited. */
  const [dialog, setDialog] = useState<"new" | Commitment | null>(null);
  const [asking, setAsking] = useState<{ key: string; what: "pay" | "remove" } | null>(null);
  const [leaving, setLeaving] = useState<Set<string>>(new Set());
  const [allPaid, setAllPaid] = useState(false);
  const subs = [...money.subs].sort((a, b) => b.yearly - a.yearly);
  const peak = Math.max(...money.weeks.map((w) => w.total), 1);
  const paid = allPaid ? money.paid : money.paid.slice(0, PAID_SHOWN);

  const onPay = (c: Commitment) => (c.varies ? setAsking({ key: c.key, what: "pay" }) : pay(c.id));
  const removeNow = async (c: Commitment) => {
    setAsking(null);
    setLeaving((s) => new Set(s).add(c.key));
    await remove({ kind: c.kind, id: c.id, name: c.name });
    // Gone from the list by now, or still there because it failed. Undo brings the same one back, so it must not stay hidden.
    setLeaving((s) => { const next = new Set(s); next.delete(c.key); return next; });
  };
  const onRemove = (c: Commitment) => (c.kind === "bill" && c.repeat !== "NONE" ? setAsking({ key: c.key, what: "remove" }) : void removeNow(c));
  const skipNow = (id: string) => {
    const b = money.bills.find((x) => x.id === id);
    setAsking(null);
    if (b) void skip(id, { name: b.name, category: b.category, amountCents: b.amountCents, dueDate: b.ymd, repeat: b.repeat, amountVaries: b.varies }, b.anchorDay ?? undefined);
  };
  const skipsTo = (id: string) => {
    const b = money.bills.find((x) => x.id === id);
    return b && b.repeat !== "NONE" && b.anchorDay ? dateLabel(nextDue(b.ymd, b.repeat, b.anchorDay), today ?? b.ymd) : "";
  };

  let row = 0;
  return (
    <div className="page mn">
      <PageIntro page="money" />
      <PageHeader title="Money" sub="What you owe and what renews, in the order it hits." action={{ label: "New bill", onClick: () => setDialog("new"), disabled: !today, tour: "money-add" }} />
      <div className="stats mn-stats">
        <Stat label="Overdue" value={money.overdueTotal} note={money.overdueCount ? plural(money.overdueCount, "bill") + " past due" : "Nothing late"} tone={money.overdueCount ? "bad" : undefined} />
        <Stat label="Due this week" value={money.weekTotal} note={plural(money.weekCount, "item")} />
        <Stat label="Next 30 days" value={money.monthTotal} note={plural(money.monthCount, "item")} />
        <Stat label="Subscriptions" value={money.yearlySubscriptions} note="per year" />
      </div>
      <div className="two">
        <div className="col">
          <div className="mn-card" data-tour="money-upcoming">
            <div className="mn-head">
              <h3>Coming up</h3>
              <p>Bills and renewals together, soonest first.</p>
            </div>
            {money.groups.length === 0 && (
              <div className="mn-empty">
                <Icon n="check" />
                <b>You are clear.</b>
                <span>No bills or renewals coming up.</span>
                <button className="btn btn-s btn-sm" type="button" onClick={() => setDialog("new")} disabled={!today}><Icon n="plus" />Add a bill or subscription</button>
              </div>
            )}
            {money.groups.map((g) => (
              <section key={g.key} aria-label={g.label}>
                <div className={"mn-grp" + (g.key === "overdue" ? " late" : "")}>
                  <b>{g.label}</b>
                  <span>{usd(g.total)}</span>
                </div>
                {g.items.map((c) => (
                  <Fragment key={c.key}>
                    <Row c={c} i={row++} leaving={leaving.has(c.key)} onOpen={() => setDialog(c)} onPay={() => onPay(c)} onRemove={() => onRemove(c)} />
                    {asking?.key === c.key && asking.what === "pay" && <PayAmount name={c.name} amount={c.amt} onPay={(cents) => { setAsking(null); pay(c.id, cents); }} onCancel={() => setAsking(null)} />}
                    {asking?.key === c.key && asking.what === "remove" && (
                      <InlineAsk label={`Remove ${c.name}?`} onCancel={() => setAsking(null)}>
                        {(cancel) => (
                          <>
                            <p>Remove {c.name}?<small>Skipping moves it to {skipsTo(c.id)}.</small></p>
                            <button type="button" autoFocus className="btn btn-s btn-sm" onClick={() => skipNow(c.id)}>Skip this one</button>
                            <button type="button" className="btn btn-s btn-sm del" onClick={() => void removeNow(c)}>Stop repeating</button>
                            <button type="button" className="btn btn-s btn-sm" onClick={cancel}>Cancel</button>
                          </>
                        )}
                      </InlineAsk>
                    )}
                  </Fragment>
                ))}
              </section>
            ))}
          </div>
        </div>
        <div className="col">
          <div className="mn-card">
            <div className="mn-head">
              <h3>Next four weeks</h3>
              <p>What leaves your account, by week.</p>
            </div>
            <div className="mn-chart" role="img" aria-label={"Due per week: " + money.weeks.map((w) => usd(w.total, false)).join(", ")}>
              {money.weeks.map((w, i) => (
                <div className="mn-col" key={w.from}>
                  <span className="mn-v">{usd(w.total, false)}</span>
                  <div className="mn-track">
                    <i className={i === 0 ? "mn-cur" : undefined} style={{ height: `${Math.max((w.total / peak) * 100, w.total ? 3 : 0)}%`, animationDelay: `${i * 90}ms` }} />
                  </div>
                  <span className="mn-wk">{i === 0 ? "This week" : dayParts(w.from).date}</span>
                </div>
              ))}
            </div>
          </div>
          <div className="mn-card">
            <div className="mn-head">
              <h3>Paid</h3>
              <p>Paid by mistake? Mark it unpaid here.</p>
            </div>
            {paid.length === 0 && <div className="mn-none">Bills you pay show up here.</div>}
            {today && paid.map((b) => (
              <div className="mn-paid" key={b.id}>
                <BrandMark name={b.name} />
                <div className="mn-nm">{b.name}<small>Due {dateLabel(b.ymd, today)} · paid {paidDay(b.paidAt!, today, timeZone)}</small></div>
                <span className="mn-amt">{usd(b.paidAmt)}<button type="button" className="link" onClick={() => unpay(b.id)} aria-label={`Mark ${b.name} unpaid`}>Mark unpaid</button></span>
              </div>
            ))}
            {money.paid.length > PAID_SHOWN && <button type="button" className="mn-more" aria-expanded={allPaid} onClick={() => setAllPaid((v) => !v)}>{allPaid ? "Show fewer" : `Show all ${money.paid.length}`}</button>}
          </div>
          <div className="mn-card" data-tour="money-subs">
            <div className="mn-head">
              <h3>Subscription review</h3>
              <p>Yearly cost, biggest first. Cancel what you no longer use.</p>
            </div>
            {subs.length === 0 && <div className="mn-none">No subscriptions yet.</div>}
            {subs.map((s, i) => (
              <div className="mn-sub" key={s.id} style={stagger(i)} data-tour={s.name === SAMPLE_SUBSCRIPTION.name ? "money-example" : undefined}>
                <BrandMark name={s.name} />
                <div className="mn-nm">
                  {s.name}
                  <small>{whenLabel(s.renew, "Renews")}</small>
                </div>
                <span className="mn-amt">{usd(s.yearly)}<small>/ year</small></span>
                <div className="mn-share"><i style={{ width: `${(s.yearly / subs[0].yearly) * 100}%`, animationDelay: `${i * 60}ms` }} /></div>
              </div>
            ))}
            {subs.length > 0 && <div className="mn-grp"><b>Total</b><span>{usd(money.yearlySubscriptions)} / year</span></div>}
          </div>
        </div>
      </div>
      <MoneyDialog open={dialog !== null} item={dialog === "new" ? null : dialog} today={today} onClose={() => setDialog(null)} onRemove={onRemove} />
    </div>
  );
}
