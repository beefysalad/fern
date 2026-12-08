"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { usd } from "@/lib/fern/utils";
import { dayParts, whenLabel, type Commitment } from "@/lib/fern/money-ui";
import { Icon } from "../icon";
import { BrandMark } from "../brand-mark";
import { MoneyDialog } from "./money-dialog";
import { useMoney } from "../hooks/money";
import { PageIntro } from "../intro/page-intro";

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

function Row({ c, i, leaving, onPay, onRemove }: { c: Commitment; i: number; leaving: boolean; onPay: (id: string) => void; onRemove: (c: Commitment) => void }) {
  const { date, weekday } = dayParts(c.ymd);
  const late = c.days < 0;
  const when = whenLabel(c.days, c.kind === "bill" ? "Due" : "Renews");
  return (
    <div className={"mn-row" + (leaving ? " out" : "")} style={stagger(i)}>
      <div className="mn-dt">
        <b className={late ? "late" : undefined}>{date}</b>
        <span>{weekday}</span>
      </div>
      <BrandMark name={c.name} />
      <div className="mn-nm">
        {c.name}
        <small>{c.note}{c.days >= 0 && c.days < 2 ? " · " + when.toLowerCase() : ""}</small>
      </div>
      <span className={"mn-pill " + (late ? "late" : c.kind)}>{late ? when : c.kind === "bill" ? "Bill" : "Renewal"}</span>
      <span className="mn-amt">{usd(c.amt)}</span>
      <div className="mn-act">
        {c.kind === "bill" && <button className="mn-pay" onClick={() => onPay(c.id)} aria-label={`Mark ${c.name} as paid`}>Mark paid</button>}
        <button className="mn-x" onClick={() => onRemove(c)} aria-label={`Remove ${c.name}`}><Icon n="x" /></button>
      </div>
    </div>
  );
}

export function MoneyView() {
  const { money, today, pay, remove } = useMoney();
  const [adding, setAdding] = useState(false);
  const [leaving, setLeaving] = useState<Set<string>>(new Set());
  const subs = [...money.subs].sort((a, b) => b.yearly - a.yearly);
  const peak = Math.max(...money.weeks.map((w) => w.total), 1);

  const onPay = (id: string) => {
    setLeaving((s) => new Set(s).add(id));
    pay(id, { onError: () => setLeaving((s) => { const next = new Set(s); next.delete(id); return next; }) });
  };
  const onRemove = (c: Commitment) => {
    setLeaving((s) => new Set(s).add(c.id));
    remove({ kind: c.kind, id: c.id }, { onError: () => setLeaving((s) => { const next = new Set(s); next.delete(c.id); return next; }) });
  };

  let row = 0;
  return (
    <div className="page mn">
      <PageIntro page="money" />
      <div className="mn-top">
        <div>
          <h1>Money</h1>
          <div className="date">What you owe and what renews, in the order it hits.</div>
        </div>
        <button className="btn btn-a btn-sm" type="button" onClick={() => setAdding(true)} disabled={!today} data-tour="money-add">
          <Icon n="plus" />
          Add
        </button>
      </div>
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
                <span>No bills or renewals in the next two months.</span>
                <button className="btn btn-s btn-sm" type="button" onClick={() => setAdding(true)} disabled={!today}><Icon n="plus" />Add a bill or subscription</button>
              </div>
            )}
            {money.groups.map((g) => (
              <section key={g.key} aria-label={g.label}>
                <div className={"mn-grp" + (g.key === "overdue" ? " late" : "")}>
                  <b>{g.label}</b>
                  <span>{usd(g.total)}</span>
                </div>
                {g.items.map((c) => <Row key={c.key} c={c} i={row++} leaving={leaving.has(c.id)} onPay={onPay} onRemove={onRemove} />)}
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
          <div className="mn-card" data-tour="money-subs">
            <div className="mn-head">
              <h3>Subscription review</h3>
              <p>Yearly cost, biggest first. Cancel what you no longer use.</p>
            </div>
            {subs.length === 0 && <div className="mn-none">No subscriptions yet.</div>}
            {subs.map((s, i) => (
              <div className="mn-sub" key={s.id} style={stagger(i)}>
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
      <MoneyDialog open={adding} today={today} onClose={() => setAdding(false)} />
    </div>
  );
}
