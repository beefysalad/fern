"use client";

import type { KeyboardEvent } from "react";
import { CAT } from "@/lib/fern/data";
import { billsDue, byCat, dueLabel, spent, txDay, usd } from "@/lib/fern/utils";
import { Icon } from "../icon";
import { useFern } from "../store";
import { BillRow } from "./shared";

export function MoneyView() {
  const { s, addExpense } = useFern();
  const sp = spent(s), b = s.money.budget, due = billsDue(s);
  const subTotal = s.money.subs.reduce((a, x) => a + x.amt, 0);
  const cats = byCat(s);
  const tx = [...s.money.tx].sort((x, y) => y.day - x.day || y.id - x.id).slice(0, 10);
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    const el = e.currentTarget;
    if (e.key === "Enter" && el.value.trim() && addExpense(el.value)) el.value = "";
  };
  return (
    <div className="page">
      <h1>Money</h1>
      <div className="date">Sample data. Nothing is connected to a bank.</div>
      <div className="stats">
        <div className="stat">
          <span className="lb">Spent this month</span>
          <div className="big">{usd(sp, false)}</div>
        </div>
        <div className="stat">
          <span className="lb">Left in budget</span>
          <div className="big" style={{ color: b - sp < 0 ? "var(--bad)" : "var(--good)" }}>
            {usd(b - sp, false)}
          </div>
        </div>
        <div className="stat">
          <span className="lb">Bills outstanding</span>
          <div className="big">
            {usd(due.reduce((a, x) => a + x.amt, 0), false)} <small>{due.length} bills</small>
          </div>
        </div>
        <div className="stat">
          <span className="lb">Subscriptions</span>
          <div className="big">
            {usd(subTotal, false)} <small>/ month</small>
          </div>
        </div>
      </div>
      <div className="two">
        <div className="col">
          <div className="card">
            <h3>Spending by category</h3>
            {cats.map(([c, v]) => (
              <div className="catrow" key={c}>
                <div className="cr-h">
                  <span>
                    <span className="dot" style={{ background: CAT[c], marginRight: 6 }} />
                    {c}
                  </span>
                  <span className="amt">{usd(v)}</span>
                </div>
                <div className="bar">
                  <i style={{ width: `${(v / sp) * 100}%`, background: CAT[c] }} />
                </div>
              </div>
            ))}
          </div>
          <div className="card">
            <h3>Recent spending</h3>
            <div className="bigadd" style={{ margin: "0 0 8px", height: 40 }}>
              <Icon n="plus" />
              <input id="expAdd" placeholder="Add an expense. Try: coffee 4.50" aria-label="Add an expense" onKeyDown={onKey} />
            </div>
            {tx.map((t) => (
              <div className="brow" key={t.id}>
                <span className="dot" style={{ background: CAT[t.cat] }} />
                <div className="t">
                  {t.name}
                  <small>
                    {t.cat} · {txDay(t.day)}
                  </small>
                </div>
                <span className="amt">−{usd(t.amt)}</span>
              </div>
            ))}
          </div>
        </div>
        <div className="col">
          <div className="card">
            <h3>Bills</h3>
            {[...s.money.bills]
              .sort((x, y) => Number(x.paid) - Number(y.paid) || x.due - y.due)
              .map((x) => (
                <BillRow key={x.id} b={x} />
              ))}
          </div>
          <div className="card">
            <h3>Subscriptions</h3>
            {[...s.money.subs]
              .sort((x, y) => x.renew - y.renew)
              .map((x) => (
                <div className="brow" key={x.name}>
                  <div className="t">
                    {x.name}
                    <small>
                      Renews {/^(Today|Tomorrow)$/.test(dueLabel(x.renew)) ? dueLabel(x.renew).toLowerCase() : dueLabel(x.renew)}
                    </small>
                  </div>
                  <span className="amt">{usd(x.amt)}</span>
                </div>
              ))}
          </div>
        </div>
      </div>
    </div>
  );
}
