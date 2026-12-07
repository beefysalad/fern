"use client";

import { useMemo, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { saveMonthlyBudget, saveTheme, saveTimeZone, saveWidgetOrder } from "@/app/actions/preferences";
import { authClient } from "@/lib/auth-client";
import { DEFAULT_ORDER } from "@/lib/fern/data";
import { parseBudgetInput } from "@/lib/fern/money-input";
import { Icon } from "../icon";
import { useFern, setTheme, originOf } from "../store";
import { CalendarSettings } from "../calendar-sync";
import { useAccountDay } from "../hooks/account";
import { qk } from "../../query-keys";

type Theme = "SYSTEM" | "LIGHT" | "DARK";
const THEMES: { id: Theme; label: string }[] = [
  { id: "SYSTEM", label: "System" },
  { id: "LIGHT", label: "Light" },
  { id: "DARK", label: "Dark" },
];

function Section({ title, hint, children }: { title: string; hint: string; children: ReactNode }) {
  return (
    <section className="set-sec">
      <div className="set-lbl">
        <h2>{title}</h2>
        <p>{hint}</p>
      </div>
      <div className="set-body">{children}</div>
    </section>
  );
}

const centsToInput = (c: number) => (c > 0 ? (c / 100).toFixed(2).replace(/\.00$/, "") : "");

export function SettingsView() {
  const { s, toast, setOrder } = useFern();
  const qc = useQueryClient();
  const { userId, preferences } = useAccountDay();
  const { data: session } = authClient.useSession();
  const prefs = preferences.data;
  const user = session?.user;

  // null = not editing, so the field shows the saved value.
  const [draft, setBudget] = useState<string | null>(null);
  const budget = draft ?? centsToInput(prefs?.monthlyBudgetCents ?? 0);
  const [budgetErr, setBudgetErr] = useState(false);

  const zones = useMemo(() => {
    const all = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [];
    return prefs && !all.includes(prefs.timeZone) ? [prefs.timeZone, ...all] : all;
  }, [prefs]);

  // Optimistic: patch the cached preferences first, roll back with a refetch if the save fails.
  const patch = (next: Partial<NonNullable<typeof prefs>>) => {
    if (userId) qc.setQueryData(qk.preferences(userId), (old: typeof prefs) => (old ? { ...old, ...next } : old));
  };
  const rollback = (msg: string) => {
    void qc.invalidateQueries({ queryKey: qk.preferences(userId) });
    toast(msg);
  };

  const pickTheme = (t: Theme, e: MouseEvent<HTMLButtonElement>) => {
    if (!prefs || t === prefs.theme) return;
    patch({ theme: t });
    if (t === "SYSTEM") {
      document.documentElement.removeAttribute("data-theme");
      try {
        localStorage.removeItem("db-theme");
      } catch {}
      saveTheme("SYSTEM").catch(() => rollback("Couldn't save your theme. Please try again."));
    } else {
      // PreferenceSync saves light/dark when the document theme changes.
      setTheme(t === "DARK" ? "dark" : "light", originOf(e));
    }
  };

  const pickZone = (zone: string) => {
    if (!prefs || zone === prefs.timeZone) return;
    patch({ timeZone: zone });
    saveTimeZone(zone)
      .then(() => {
        void qc.invalidateQueries({ queryKey: ["money", userId] });
        toast("Time zone updated");
      })
      .catch(() => rollback("Couldn't save your time zone. Please try again."));
  };

  const commitBudget = () => {
    if (!prefs) return;
    const cents = parseBudgetInput(budget);
    if (cents === null) {
      setBudgetErr(true);
      return;
    }
    setBudgetErr(false);
    setBudget(null);
    if (cents === prefs.monthlyBudgetCents) return;
    patch({ monthlyBudgetCents: cents });
    saveMonthlyBudget(cents)
      .then(() => {
        void qc.invalidateQueries({ queryKey: ["money", userId] });
        toast(cents ? "Monthly budget saved" : "Monthly budget cleared");
      })
      .catch(() => rollback("Couldn't save your budget. Please try again."));
  };
  const onBudgetKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") e.currentTarget.blur();
  };

  const isDefaultOrder = s.order.join() === DEFAULT_ORDER.join();
  const resetLayout = () => {
    setOrder([...DEFAULT_ORDER]);
    saveWidgetOrder([...DEFAULT_ORDER])
      .then(() => toast("Dashboard layout reset"))
      .catch(() => toast("Couldn't reset the layout. Please try again."));
  };

  return (
    <div className="page set">
      <h1>Settings</h1>
      <div className="date">Make Fern feel like yours.</div>

      <div className="set-id">
        <span className="set-av">
          {user?.image ? (
            // eslint-disable-next-line @next/next/no-img-element -- remote Google avatar, tiny, no optimizer needed
            <img src={user.image} alt="" referrerPolicy="no-referrer" width={52} height={52} />
          ) : (
            (user?.name ?? "?").charAt(0).toUpperCase()
          )}
        </span>
        <div className="set-id-t">
          <b>{user?.name ?? " "}</b>
          <span>{user?.email ?? " "}</span>
        </div>
        <span className="tg good">
          <Icon n="check" />
          Signed in
        </span>
      </div>

      <Section title="Appearance" hint="Choose how Fern looks. System follows your device.">
        <div className="set-themes" role="radiogroup" aria-label="Theme">
          {THEMES.map(({ id, label }) => (
            <button
              key={id}
              role="radio"
              aria-checked={prefs?.theme === id}
              className={"set-theme" + (prefs?.theme === id ? " on" : "")}
              disabled={!prefs}
              onClick={(e) => pickTheme(id, e)}
            >
              <span className={"set-prev " + id.toLowerCase()} aria-hidden="true">
                <i />
                <i />
                <i />
              </span>
              <span className="set-theme-l">
                {label}
                {prefs?.theme === id && <Icon n="check" />}
              </span>
            </button>
          ))}
        </div>
      </Section>

      <Section title="Time zone" hint="Decides when “today” starts for your tasks, habits and bills.">
        <label className="set-field">
          <span className="set-sel">
            <select aria-label="Time zone" value={prefs?.timeZone ?? ""} disabled={!prefs} onChange={(e) => pickZone(e.target.value)}>
              {!prefs && <option value="">Loading…</option>}
              {zones.map((z) => (
                <option key={z} value={z}>
                  {z.replace(/_/g, " ")}
                </option>
              ))}
            </select>
            <Icon n="chevr" />
          </span>
        </label>
      </Section>

      <Section title="Calendars" hint="Two-way sync with your Google Calendar: events show up here, and events you make here show up there.">
        <CalendarSettings />
      </Section>

      <Section title="Monthly budget" hint="Your spending target. Money shows progress against it. Leave empty for none.">
        <label className="set-field">
          <span className={"set-amt" + (budgetErr ? " bad" : "")}>
            <b aria-hidden="true">₱</b>
            <input
              inputMode="decimal"
              placeholder="0"
              aria-label="Monthly budget in dollars"
              aria-invalid={budgetErr}
              value={budget}
              disabled={!prefs}
              onChange={(e) => {
                setBudget(e.target.value);
                setBudgetErr(false);
              }}
              onBlur={commitBudget}
              onKeyDown={onBudgetKey}
            />
            <em>per month</em>
          </span>
          {budgetErr && <span className="set-err">Enter an amount like 1200 or 1,200.50.</span>}
        </label>
      </Section>

      <Section title="Dashboard" hint="Drag cards on Today to reorder them. Reset puts them back.">
        <button className="btn btn-s btn-sm" disabled={isDefaultOrder} onClick={resetLayout}>
          <Icon n="back" />
          Reset layout
        </button>
      </Section>
    </div>
  );
}
