"use client";

import { useId, useMemo, useState, useSyncExternalStore, type Dispatch, type ReactNode } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { ASSISTANTS, type Assistant } from "@/lib/fern/assistant";
import { NAVMETA } from "@/lib/fern/data";
import { anyLook, USUAL_LOOK, type HomeLook } from "@/lib/fern/home-look";
import { INTROS } from "@/lib/fern/intros";
import { CODEX_LOGIN_COMMAND, mcpOAuthCommand } from "@/lib/fern/mcp-command";
import { ACCENT_KEYS, ACCENTS, USE_FOR, type OnboardingInput } from "@/lib/fern/onboarding";
import { COMPUTER_ONLY, PHONE_TABS, sidebarSections } from "@/lib/fern/sidebar";
import { starterTasks } from "@/lib/fern/starter";
import { fmt } from "@/lib/fern/utils";
import { CLOTHES, Colors, HAIR, Preview, SKIN, Style, type Sheet } from "../app/virtual-home/look-controls";
import type { RoomId } from "../app/virtual-home/map";
import "../app/virtual-home/virtual-home.css";
import { Choice, TimeChoice } from "../fields";
import { Icon } from "../icon";
import { NAME_MAX, type FlowAction, type StepId } from "./flow-state";
import { bedtime, TOUR } from "./home-scene";
import { stepVariants } from "./motion";

export type StepProps = {
  draft: OnboardingInput;
  dispatch: Dispatch<FlowAction>;
  dir: 1 | -1;
  error: string | null;
  onEnter: () => void;
  wide: boolean;
  /** The drawn character. Null while it loads, "failed" when it can't. */
  sheet: Sheet | "failed";
  tour: { at: RoomId | null; seen: readonly RoomId[]; go: (room: RoomId) => void };
  assistant: { picked: Assistant | null; pick: (a: Assistant | null) => void };
};

const USE_LABEL = { work: "Work", personal: "Personal", health: "Health", home: "Home" } as const;
const firstName = (name: string) => name.trim().split(/\s+/)[0];

function Slide({ dir, children }: { dir: 1 | -1; children: ReactNode }) {
  const reduced = useReducedMotion() ?? false;
  return (
    <motion.div className="ob-step" custom={dir} variants={stepVariants(reduced)} initial="initial" animate="animate" exit="exit">
      {children}
    </motion.div>
  );
}

/** Buttons where the pressed ones are picked. */
function Chips<T extends string | number>({ label, options, on, onPick }: { label: string; options: readonly { value: T; label: string }[]; on: (v: T) => boolean; onPick: (v: T) => void }) {
  return (
    <div className="ob-chips" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" className={"ob-chip" + (on(o.value) ? " on" : "")} aria-pressed={on(o.value)} onClick={() => onPick(o.value)}>{o.label}</button>
      ))}
    </div>
  );
}

function Welcome({ draft, dispatch, dir, error, onEnter, wide }: StepProps) {
  const id = useId();
  return (
    <Slide dir={dir}>
      <h1>Welcome home.</h1>
      <p className="ob-sub">Fern is one place for your tasks, time, habits and money.{wide && " It comes with a small home that shows how your day is going."}</p>
      <label className="ob-label" htmlFor={id}>What should we call you?</label>
      <input
        id={id}
        className={"ob-input" + (error ? " err" : "")}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? id + "-err" : undefined}
        value={draft.name}
        maxLength={NAME_MAX}
        autoComplete="name"
        placeholder="Your name"
        onChange={(e) => dispatch({ type: "set", patch: { name: e.target.value } })}
        onKeyDown={(e) => { if (e.key === "Enter") onEnter(); }}
      />
      {error && <div id={id + "-err"} className="ob-err" role="alert">{error}</div>}
    </Slide>
  );
}

const PETS = [{ value: "cat", label: "A cat" }, { value: "dog", label: "A dog" }, { value: "none", label: "Just me" }] as const;

function You({ draft, dispatch, dir, sheet }: StepProps) {
  const look = draft.homeLook ?? USUAL_LOOK;
  const onChange = (change: Partial<HomeLook>) => dispatch({ type: "set", patch: { homeLook: { ...look, ...change } } });
  const own = { look, onChange };
  return (
    <Slide dir={dir}>
      <h1>This is you{draft.name.trim() && `, ${firstName(draft.name)}`}.</h1>
      <p className="ob-sub">You live here now. Make the character look like you.</p>
      {sheet === "failed" ? <p className="ob-hint" role="status">The character could not load. You can go on, and choose it later in Virtual Home.</p> : <Preview sheet={sheet} />}
      <div className="ob-look">
        <Style label="Body" field="body" {...own} />
        <Colors label="Skin" field="skin" options={SKIN} {...own} />
        <Style label="Hair" field="hair" {...own} />
        {look.hair !== "none" && <Colors label="Hair color" field="hairColor" options={HAIR} {...own} />}
        <Style label="Top" field="top" {...own} />
        <Colors label="Top color" field="topColor" options={CLOTHES} {...own} />
        <Style label="Jacket" field="jacket" {...own} />
        {look.jacket !== "none" && <Colors label="Jacket color" field="jacketColor" options={CLOTHES} {...own} />}
      </div>
      <button type="button" className="ob-link" onClick={() => onChange(anyLook(look.pet))}>Surprise me</button>
      <div className="ob-label">Who lives with you?</div>
      <Chips label="Pet" options={PETS} on={(v) => look.pet === v} onPick={(pet) => onChange({ pet })} />
      <p className="ob-hint">Change it any time in Virtual Home, with more clothes and glasses.</p>
    </Slide>
  );
}

const AREAS = USE_FOR.map((value) => ({ value, label: USE_LABEL[value] }));

function Life({ draft, dispatch, dir, wide }: StepProps) {
  const { useFor } = draft;
  return (
    <Slide dir={dir}>
      <h1>What will you use Fern for?</h1>
      <p className="ob-sub">Each one becomes a list with a first task{wide && ", and goes up on your whiteboard"}. Pick none and you get all four.</p>
      <Chips label="Areas of your life" options={AREAS} on={(k) => useFor.includes(k)} onPick={(k) => dispatch({ type: "set", patch: { useFor: USE_FOR.filter((u) => (u === k) !== useFor.includes(u)) } })} />
      <ul className="ob-tasks" aria-label="Your first tasks">
        {starterTasks(useFor).map((t) => <li key={t.title}>{t.title}</li>)}
      </ul>
      <div className="ob-label">Your color</div>
      <div className="ob-swatches" role="group" aria-label="Your color">
        {ACCENT_KEYS.map((k) => (
          <button key={k} type="button" className={"ob-sw" + (draft.accent === k ? " on" : "")} aria-label={ACCENTS[k].label} title={ACCENTS[k].label} aria-pressed={draft.accent === k} style={{ background: ACCENTS[k].light }} onClick={() => dispatch({ type: "set", patch: { accent: k } })} />
        ))}
      </div>
    </Slide>
  );
}

const hours = (minutes: number) => {
  const h = Math.floor(minutes / 60), m = minutes % 60;
  return m === 0 ? `${h} hours` : `${h} h ${m} min`;
};
/** 6 to 10 hours in 15-minute steps, the same list the Sleep page offers. */
const SLEEP_OPTIONS = Array.from({ length: 17 }, (_, i) => ({ value: 360 + i * 15, label: hours(360 + i * 15) }));
const browserZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** The three settings that make Today and Sleep correct from the first day. */
function Rhythm({ draft, dispatch, dir }: StepProps) {
  // The server has no browser zone; it reads as empty there and fills in once on the client.
  const detected = useSyncExternalStore(() => () => {}, browserZone, () => "");
  const zone = draft.timeZone || detected, { wakeMinutes, sleepNeedMinutes } = draft;
  const zones = useMemo(() => {
    const all = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [];
    return zone && !all.includes(zone) ? [zone, ...all] : all;
  }, [zone]);
  const wake = (m: number) => dispatch({ type: "set", patch: { wakeMinutes: (m + 1440) % 1440 } });
  return (
    <Slide dir={dir}>
      <h1>When do you wake up?</h1>
      <p className="ob-sub">Fern suggests a bedtime from this. Any hours work, night shifts too.</p>
      <div className="ob-wake">
        <button type="button" aria-label="15 minutes earlier" onClick={() => wake(wakeMinutes - 15)}>−</button>
        <TimeChoice ariaLabel="Wake time" value={wakeMinutes} onChange={wake} className="ob-time" />
        <button type="button" aria-label="15 minutes later" onClick={() => wake(wakeMinutes + 15)}>+</button>
      </div>
      <div className="ob-two">
        <div>
          <div className="ob-label">Sleep I want</div>
          <Choice ariaLabel="Sleep goal" className="w-full" value={sleepNeedMinutes} onChange={(m) => dispatch({ type: "set", patch: { sleepNeedMinutes: m } })} options={SLEEP_OPTIONS} />
        </div>
        <div>
          <div className="ob-label">Time zone</div>
          <Choice ariaLabel="Time zone" className="w-full" value={zone || null} placeholder="Detecting…" onChange={(z) => dispatch({ type: "set", patch: { timeZone: z } })} options={zones.map((z) => ({ value: z, label: z.replace(/_/g, " ") }))} />
        </div>
      </div>
      <div className="ob-night" role="status">
        <div>In bed by <b>{fmt(bedtime(draft))}</b></div>
        <i aria-hidden="true" />
        <div>Up at <b>{fmt(wakeMinutes)}</b></div>
      </div>
    </Slide>
  );
}

function Tour({ dir, tour }: StepProps) {
  return (
    <Slide dir={dir}>
      <h1>Every room does something.</h1>
      <p className="ob-sub">Pick a room and you walk there, or click the floor and explore.</p>
      <ul className="ob-tour">
        {TOUR.map((r) => (
          <li key={r.id}>
            <button type="button" aria-current={tour.at === r.id || undefined} onClick={() => tour.go(r.id)}>
              <span className="ob-seen">{tour.seen.includes(r.id) && <><Icon n="check" /><span className="sr-only">Visited</span></>}</span>
              <span><b>{r.name}</b><small>{r.does}</small></span>
              <em>{r.pages}</em>
            </button>
          </li>
        ))}
      </ul>
      <p className="ob-hint">Calendar, Pages, Briefings and Passwords have no room. They are in the sidebar.</p>
    </Slide>
  );
}

const DESK = [...ASSISTANTS.map((a) => ({ value: a.id as Assistant | "none", label: a.label })), { value: "none" as const, label: "Not now" }];

/** Optional, last: the way to let Claude Code or Codex write briefings. Needs no secret, so the command is safe to show. */
function AssistantStep({ dir, assistant: { picked, pick } }: StepProps) {
  const origin = useSyncExternalStore(() => () => {}, () => window.location.origin, () => "");
  const command = picked && mcpOAuthCommand(origin || "https://your-fern-address", picked);
  const [copy, setCopy] = useState<"idle" | "copied" | "failed">("idle");
  const onCopy = async () => {
    try { await navigator.clipboard.writeText(command!); setCopy("copied"); } catch { setCopy("failed"); }
  };
  return (
    <Slide dir={dir}>
      <h1>There is a desk for your assistant.</h1>
      <p className="ob-sub">Connect Claude Code or Codex and it can add tasks and write you a daily briefing. You approve what it may do on a Fern page, and can disconnect it any time in Settings.</p>
      <Chips label="Your assistant" options={DESK} on={(v) => (picked ?? "none") === v} onPick={(v) => { pick(v === "none" ? null : v); setCopy("idle"); }} />
      {!picked ? <p className="ob-hint">The desk stays empty. You can connect one later in Settings.</p> : (
        <>
          <div className="ob-cmd">
            <code aria-label="Connect command">{command}</code>
            <button type="button" className="btn btn-s btn-sm" onClick={() => void onCopy()}>{copy === "copied" ? "Copied" : copy === "failed" ? "Press Ctrl C" : "Copy"}</button>
          </div>
          <ol className="ob-steps">
            <li>Run this in your terminal.</li>
            {picked === "codex" ? (
              <li>Your browser opens on Fern. Switch on <b>Allow changes</b> so it can save briefings, then click Allow. If it did not open, run <code>{CODEX_LOGIN_COMMAND}</code>.</li>
            ) : (
              <li>In Claude Code type <code>/mcp</code> and choose Authenticate. On the Fern page, switch on <b>Allow changes</b> so it can save briefings, then click Allow.</li>
            )}
            <li>Then say: <b>&ldquo;Summarise my day and save it to Fern&rdquo;</b>.</li>
          </ol>
          <p className="ob-hint">This is a preview. It takes its seat once it is connected.</p>
        </>
      )}
    </Slide>
  );
}

const ON_PHONE = sidebarSections([]).flatMap((s) => s.pages.map(([k]) => k)).filter((k) => !COMPUTER_ONLY.includes(k));
const PageList = ({ title, pages }: { title: string; pages: typeof ON_PHONE }) => (
  <>
    <h2 className="ob-label">{title}</h2>
    <ul className="ob-pages">
      {pages.map((k) => <li key={k}><Icon n={NAVMETA[k][1]} /><div><b>{NAVMETA[k][0]}</b><span>{INTROS[k].summary}</span></div></li>)}
    </ul>
  </>
);

function Pages({ dir }: StepProps) {
  return (
    <Slide dir={dir}>
      <h1>Here is what&rsquo;s in Fern.</h1>
      <PageList title="At the bottom of your screen" pages={ON_PHONE.filter((k) => PHONE_TABS.includes(k))} />
      <PageList title="Under More" pages={ON_PHONE.filter((k) => !PHONE_TABS.includes(k))} />
      <p className="ob-hint">On a computer, Fern also has a small home you can walk around in.</p>
    </Slide>
  );
}

export const STEP_VIEW: Record<StepId, (p: StepProps) => ReactNode> = {
  welcome: (p) => <Welcome {...p} />,
  you: (p) => <You {...p} />,
  life: (p) => <Life {...p} />,
  rhythm: (p) => <Rhythm {...p} />,
  tour: (p) => <Tour {...p} />,
  assistant: (p) => <AssistantStep {...p} />,
  pages: (p) => <Pages {...p} />,
};
