"use client";

import { useEffect, useMemo, useState, useSyncExternalStore, type MouseEvent, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { saveHiddenPagesAction, saveAccentAction, savePaletteAction, saveTheme, saveTimeZone, saveUseForAction } from "@/app/actions/preferences";
import { HIDEABLE_PAGES, sidebarSections, type SidebarKey } from "@/lib/fern/sidebar";
import { ACCENT_KEYS, ACCENTS, LIST_OF, USE_FOR, type AccentKey, type UseFor } from "@/lib/fern/onboarding";
import { PALETTE_KEYS, PALETTES, type PaletteKey } from "@/lib/fern/palettes";
import { applyPalette } from "../palette-live";
import { useHomeOnToday } from "../hooks/home-on-today";
import { useIntros } from "../hooks/intros";
import { useFlow } from "../hooks/flow";
import { PresetForm } from "./flow-presets";
import { FLOW_PRESET_LIMITS } from "@/lib/fern/flow";
import { authClient } from "@/lib/auth-client";
import { fetchMyFeedback } from "@/app/actions/feedback";
import type { MyFeedback } from "@/server/feedback";
import Link from "next/link";
import { Icon, type IconName } from "../icon";
import { FeedbackForm } from "../feedback-form";
import { useFern, setTheme, originOf } from "../store";
import { CalendarSettings } from "../calendar-sync";
import { useGithub, useGithubReturn } from "../hooks/github";
import { GithubConnection } from "./github-connection";
import { McpTokens } from "./mcp-tokens";
import { McpApps } from "./mcp-apps";
import { useAccountDay } from "../hooks/account";
import { Choice } from "../fields";
import { qk } from "../../query-keys";
import { SETTINGS_TABS, settingsTab, settingsTabHref, type SettingsTab } from "@/lib/fern/settings-tabs";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

type Theme = "SYSTEM" | "LIGHT" | "DARK";
const THEMES: { id: Theme; label: string }[] = [
  { id: "SYSTEM", label: "System" },
  { id: "LIGHT", label: "Light" },
  { id: "DARK", label: "Dark" },
];

const TAB_EVENT = "fern:settings-tab";
function subscribeTab(onChange: () => void) {
  window.addEventListener("popstate", onChange);
  window.addEventListener(TAB_EVENT, onChange);
  return () => { window.removeEventListener("popstate", onChange); window.removeEventListener(TAB_EVENT, onChange); };
}

/** The token UI for assistants that cannot use the sign-in flow. Collapsed, so the OAuth steps lead. */
function AdvancedTokens({ onBusyChange }: { onBusyChange: (busy: boolean) => void }) {
  const [open, setOpen] = useState(false);
  // Mounted on first open, then kept (only hidden) so folding it never loses a token that is waiting for Done.
  const [opened, setOpened] = useState(false);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div>
        <button className="btn btn-s btn-sm cx-tap" aria-expanded={open} aria-controls="mcp-token-panel" onClick={() => { setOpen(!open); setOpened(true); }}>
          Access tokens (advanced)
        </button>
      </div>
      {opened && <div id="mcp-token-panel" hidden={!open}><McpTokens onBusyChange={onBusyChange} /></div>}
    </div>
  );
}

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


/** Left out when this copy of Fern has no GitHub App. */
function GithubSettings() {
  useGithubReturn();
  const github = useGithub();
  if (!github.status || github.status.state === "off") return null;
  return (
    <Section title="GitHub" hint="Import issues as tickets in Projects. Fern can only read, and only the repositories you pick.">
      <GithubConnection github={github} from="settings" />
    </Section>
  );
}

function FeedbackCard() {
  const [mine, setMine] = useState<MyFeedback | null | undefined>(undefined);
  useEffect(() => { let live = true; fetchMyFeedback().then((m) => live && setMine(m), () => live && setMine(null)); return () => { live = false; }; }, []);
  return (
    <div className="rv-set">
      <h3>Enjoyed Fern or found it useful?</h3>
      <p>I would really appreciate your feedback. It is the best way to help me decide what to build next.</p>
      {mine === undefined ? <p className="rv-empty">Loading…</p> : <FeedbackForm initial={mine} signedIn />}
      <Link className="rv-link" href="/review">See what others said</Link>
    </div>
  );
}

export function SettingsView() {
  const { toast } = useFern();
  const qc = useQueryClient();
  const { userId, preferences } = useAccountDay();
  const { data: session } = authClient.useSession();
  const prefs = preferences.data;
  const user = session?.user;
  const flow = useFlow();
  const flowPresets = flow.summary?.prefs.presets;
  const savePresets = (list: NonNullable<typeof flowPresets>) => { void flow.savePresets(list).then((ok) => { if (!ok) toast("Couldn't save your presets. Please try again."); }); };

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

  const pickPalette = (key: PaletteKey) => {
    if (!prefs || key === prefs.palette) return;
    const { palette: before, accent: accentBefore } = prefs;
    // A new theme brings its own accent: any override is cleared with it.
    patch({ palette: key, accent: "violet" });
    applyPalette(key, "violet");
    savePaletteAction(key).catch(() => {
      applyPalette(before, accentBefore);
      rollback("Couldn't save your theme. Please try again.");
    });
  };

  const pickAccent = (key: AccentKey) => {
    if (!prefs || key === prefs.accent) return;
    const before = prefs.accent;
    patch({ accent: key });
    applyPalette(prefs.palette, key);
    saveAccentAction(key).catch(() => {
      applyPalette(prefs.palette, before);
      rollback("Couldn't save your accent. Please try again.");
    });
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

  const toggleArea = (k: UseFor) => {
    if (!prefs) return;
    const next = USE_FOR.filter((x) => (x === k ? !prefs.useFor.includes(k) : prefs.useFor.includes(x)));
    patch({ useFor: next });
    saveUseForAction(next).catch(() => rollback("Couldn't save your lists. Please try again."));
  };

  const toggleHidden = (k: SidebarKey) => {
    if (!prefs) return;
    const next = HIDEABLE_PAGES.filter((x) => (x === k ? !prefs.hiddenPages.includes(k) : prefs.hiddenPages.includes(x)));
    patch({ hiddenPages: next });
    saveHiddenPagesAction(next).catch(() => rollback("Couldn't save your sidebar. Please try again."));
  };

  const homeOnToday = useHomeOnToday();
  const intros = useIntros();
  const [resetting, setResetting] = useState(false);
  // True only while a token is being made or waits for Done: keeps the Connections tab alive so it is not lost.
  const [tokenBusy, setTokenBusy] = useState(false);
  const replayTips = () => {
    setResetting(true);
    intros
      .reset()
      .then(() => toast("Page tips will show again"))
      .catch(() => toast("Couldn't reset the page tips. Please try again."))
      .finally(() => setResetting(false));
  };

  // The tab lives in the address (?tab=connections) so reloads and links land on it; General is the bare page.
  const tab = useSyncExternalStore(subscribeTab, () => settingsTab(window.location.search), () => "general" as SettingsTab);
  const pickTab = (next: SettingsTab) => {
    window.history.replaceState(null, "", settingsTabHref(next));
    window.dispatchEvent(new Event(TAB_EVENT));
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

      <Tabs value={tab} onValueChange={(v) => pickTab(v as SettingsTab)}>
        <TabsList variant="line" className="set-tabs -ml-[9px]" aria-label="Settings sections">
          {SETTINGS_TABS.map((t) => (
            <TabsTrigger key={t.id} value={t.id}>{t.label}</TabsTrigger>
          ))}
        </TabsList>

        <TabsContent value="general">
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

          <Section title="Theme" hint="Pick a colour theme for inside Fern. It works with light and dark, and the landing page stays as it is.">
            <div className="set-themes" role="radiogroup" aria-label="Colour theme">
              {PALETTE_KEYS.map((key) => {
                const { label, vibe, light, dark } = PALETTES[key];
                const on = prefs?.palette === key;
                return (
                  <button
                    key={key}
                    role="radio"
                    aria-checked={on}
                    aria-label={`${label}: ${vibe}`}
                    className={"set-theme" + (on ? " on" : "")}
                    disabled={!prefs}
                    onClick={() => pickPalette(key)}
                  >
                    <span
                      className="set-prev pal"
                      aria-hidden="true"
                      style={{
                        "--pl-bg": light.bg, "--pl-line": light.line, "--pl-acc": light.accent,
                        "--pd-bg": dark.bg, "--pd-line": dark.line, "--pd-acc": dark.accent,
                      } as React.CSSProperties}
                    >
                      <i />
                      <i />
                      <i />
                    </span>
                    <span className="set-theme-l">
                      {label}
                      {on && <Icon n="check" />}
                    </span>
                  </button>
                );
              })}
            </div>
          </Section>

          <Section title="Accent" hint="The highlight colour for buttons and links. Picking a theme resets it to that theme's own.">
            <div className="set-accs" role="radiogroup" aria-label="Accent colour">
              {(["violet", ...ACCENT_KEYS.filter((k) => k !== "violet")] as AccentKey[]).map((key) => {
                const isDefault = key === "violet";
                const colors = isDefault && prefs ? PALETTES[prefs.palette] : null;
                const light = colors ? colors.light.accent : ACCENTS[key].light;
                const dark = colors ? colors.dark.accent : ACCENTS[key].dark;
                const label = isDefault ? "Theme" : ACCENTS[key].label;
                const on = prefs?.accent === key;
                return (
                  <button
                    key={key}
                    role="radio"
                    aria-checked={on}
                    aria-label={isDefault ? "Theme's own accent" : `${label} accent`}
                    className={"set-acc" + (on ? " on" : "")}
                    disabled={!prefs}
                    onClick={() => pickAccent(key)}
                  >
                    <i aria-hidden="true" style={{ "--al": light, "--ad": dark } as React.CSSProperties} />
                    {label}
                    {on && <Icon n="check" />}
                  </button>
                );
              })}
            </div>
          </Section>

          <Section title="Time zone" hint="Decides when “today” starts for your tasks, habits and bills.">
            <div className="set-field">
              <Choice
                ariaLabel="Time zone"
                className="w-full max-w-sm"
                value={prefs?.timeZone ?? null}
                disabled={!prefs}
                placeholder="Loading…"
                onChange={pickZone}
                options={zones.map((z) => ({ value: z, label: z.replace(/_/g, " ") }))}
              />
            </div>
          </Section>

        </TabsContent>

        <TabsContent value="workspace">
          <Section title="Flow presets" hint="Your own session lengths. They sit next to 25/5, 50/10 and 15/3 on Flow and Today.">
            {flowPresets === undefined ? (
              <p className="set-hint">Loading…</p>
            ) : (
              <>
                {flowPresets.length > 0 && (
                  <ul className="fl-plist" aria-label="Your saved presets">
                    {flowPresets.map((p, i) => (
                      <li key={`${p.focus}/${p.break}`} className="fl-prow">
                        <span>{p.focus} min focus, {p.break} min break</span>
                        <button type="button" aria-label={`Remove ${p.focus} minute focus preset`} onClick={() => savePresets(flowPresets.filter((_, j) => j !== i))}>Remove</button>
                      </li>
                    ))}
                  </ul>
                )}
                {flowPresets.length < FLOW_PRESET_LIMITS.max ? (
                  <PresetForm
                    key={flowPresets.length}
                    idPrefix="set-flow"
                    initial={{ focus: 40, break: 8 }}
                    saved={flowPresets}
                    actions={[{ label: "Add preset", primary: true, save: true, onClick: (p) => savePresets([...flowPresets, p]) }]}
                  />
                ) : (
                  <p className="set-hint">You have saved {FLOW_PRESET_LIMITS.max} presets. Remove one to add another.</p>
                )}
              </>
            )}
          </Section>

          <Section title="Lists" hint="The lists you can filter by on the Tasks page. Pick none to show all four.">
            <div className="ob-chips" role="group" aria-label="Lists on the Tasks page">
              {USE_FOR.map((k) => {
                const on = !!prefs?.useFor.includes(k);
                return (
                  <button key={k} type="button" className={"ob-chip" + (on ? " on" : "")} aria-pressed={on} disabled={!prefs} onClick={() => toggleArea(k)}>
                    {LIST_OF[k]}
                  </button>
                );
              })}
            </div>
          </Section>

          <Section title="Today" hint="On computers, Today can show the room your character is in.">
            <div className="ob-chips">
              <button type="button" className={"ob-chip" + (homeOnToday.on ? " on" : "")} aria-pressed={homeOnToday.on} disabled={!homeOnToday.ready || homeOnToday.off} onClick={() => void homeOnToday.set(!homeOnToday.on)}>
                Virtual Home
              </button>
            </div>
            {homeOnToday.off && <p className="set-hint">Switch on Virtual Home under Sidebar first.</p>}
          </Section>

          <Section title="Sidebar" hint="Switch off pages you don't use. They still open from Quick add and links. Today always stays.">
            <div className="set-side" role="group" aria-label="Pages in the sidebar">
              {sidebarSections([]).map(({ title, pages }) => (
                <div key={title ?? "top"} className="set-side-grp">
                  <div className="sh">{title ?? "Under Today"}</div>
                  {pages.filter(([k]) => k !== "today").map(([k, label, icon]) => {
                    const on = !prefs?.hiddenPages.includes(k);
                    return (
                      <div key={k} className="set-side-row">
                        <Icon n={icon as IconName} />
                        <span>{label}</span>
                        <button type="button" className={"rm-sw" + (on ? " on" : "")} role="switch" aria-checked={on} aria-label={`Show ${label} in the sidebar`} disabled={!prefs} onClick={() => toggleHidden(k)}><i /></button>
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          </Section>

          <Section title="Page tips" hint="Each page shows a short intro the first time you open it. Use the ? in the top bar to tour a page again.">
            <button className="btn btn-s btn-sm" disabled={resetting || !intros.seen?.length} onClick={replayTips}>
              <Icon n="help" />
              Show page tips again
            </button>
          </Section>

        </TabsContent>

        <TabsContent value="connections" keepMounted={tokenBusy}>
          <Section title="Calendars" hint="Two-way sync with your Google Calendar: events show up here, and events you make here show up there.">
            <CalendarSettings />
          </Section>

          <GithubSettings />

          <Section title="Connect an assistant" hint="Let Claude Code, Codex or another MCP assistant read, and optionally change, parts of your Fern. You approve it on a Fern page and can disconnect it here any time.">
            <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
              <McpApps />
              <AdvancedTokens onBusyChange={setTokenBusy} />
            </div>
          </Section>

        </TabsContent>

        <TabsContent value="feedback">
          <Section title="Feedback" hint="Rate Fern and tell me what to improve.">
            <FeedbackCard />
          </Section>

        </TabsContent>
      </Tabs>
    </div>
  );
}
