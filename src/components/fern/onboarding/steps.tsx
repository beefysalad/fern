"use client";

import { useMemo, useState, useSyncExternalStore, type Dispatch, type KeyboardEvent } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { FernLogo } from "../logo";
import { Icon } from "../icon";
import { ACCENT_KEYS, ACCENTS, AVATAR_KEYS, SLEEP_CHOICES, USE_FOR, WAKE_CHOICES, type OnboardingInput } from "@/lib/fern/onboarding";
import { mcpOAuthCommand } from "@/lib/fern/mcp-command";
import { Choice } from "../fields";
import { SIDEBAR_NAV } from "@/lib/fern/data";
import { INTROS } from "@/lib/fern/intros";
import { AVATARS, AvatarGlyph, MemberCard } from "./card";
import { stepVariants } from "./motion";
import { type FlowAction, type StepId } from "./flow-state";

type Props = { draft: OnboardingInput; dispatch: Dispatch<FlowAction>; dir: 1 | -1; error: string | null; onEnter: () => void };

const USE_LABEL = { work: "Work", personal: "Personal", health: "Health", home: "Home" } as const;

function Slide({ dir, children, narrow }: { dir: 1 | -1; children: React.ReactNode; narrow?: boolean }) {
  const reduced = useReducedMotion() ?? false;
  return (
    <motion.div className={"ob-step" + (narrow ? " narrow" : "")} custom={dir} variants={stepVariants(reduced)} initial="initial" animate="animate" exit="exit">
      {children}
    </motion.div>
  );
}

function Welcome({ dir }: Props) {
  return (
    <Slide dir={dir} narrow>
      <div className="ob-welcome">
        <div className="ob-welcome-logo">
          <FernLogo size={72} withWordmark={false} />
        </div>
        <h1>Welcome to Fern.</h1>
        <p>Thank you for using Fern. We&rsquo;re glad you&rsquo;re here. Let&rsquo;s set up your studio, it only takes a minute.</p>
      </div>
    </Slide>
  );
}

function NameStep({ draft, dispatch, dir, error, onEnter }: Props) {
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") onEnter();
  };
  return (
    <Slide dir={dir} narrow>
      <span className="ob-pill warn">Make it yours</span>
      <h1>A studio for you.</h1>
      <p className="ob-sub">Fern is your personal space for tasks, time and money. What should we call you?</p>
      <input
        className={"ob-input" + (error ? " err" : "")}
        aria-label="Your name"
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? "ob-name-err" : undefined}
        value={draft.name}
        maxLength={80}
        autoFocus
        autoComplete="name"
        placeholder="Your name"
        onChange={(e) => dispatch({ type: "set", patch: { name: e.target.value } })}
        onKeyDown={onKey}
      />
      {error && (
        <div id="ob-name-err" className="ob-err" role="alert">
          {error}
        </div>
      )}
    </Slide>
  );
}

function CardStep({ draft, dispatch, dir }: Props) {
  const reduced = useReducedMotion();
  const [tilt, setTilt] = useState({ x: 0, y: 0 });
  return (
    <Slide dir={dir}>
      <span className="ob-pill accent">Your card</span>
      <h1 className="ob-h-sm">Welcome to Fern, {draft.name.trim().split(/\s+/)[0] || "friend"} 👋</h1>
      <p className="ob-sub">Pick a colour and a picture for your card. The colour tints your dashboard.</p>
      <div
        className="ob-stage"
        onMouseMove={(e) => {
          if (reduced) return;
          const r = e.currentTarget.getBoundingClientRect();
          setTilt({ x: ((e.clientX - r.left) / r.width - 0.5) * 12, y: -((e.clientY - r.top) / r.height - 0.5) * 12 });
        }}
        onMouseLeave={() => setTilt({ x: 0, y: 0 })}
      >
        <MemberCard name={draft.name} accent={draft.accent} avatar={draft.avatar} tilt={tilt} />
      </div>
      <div className="ob-pickers">
        <div className="ob-swatches" role="group" aria-label="Accent colour">
          {ACCENT_KEYS.map((k) => (
            <motion.button
              key={k}
              type="button"
              className={"ob-sw" + (draft.accent === k ? " on" : "")}
              aria-label={ACCENTS[k].label}
              aria-pressed={draft.accent === k}
              style={{ background: ACCENTS[k].light, color: ACCENTS[k].light }}
              whileHover={{ scale: 1.12 }}
              whileTap={{ scale: 0.92 }}
              onClick={() => dispatch({ type: "set", patch: { accent: k } })}
            />
          ))}
        </div>
        <div className="ob-avatars" role="group" aria-label="Picture">
          {AVATAR_KEYS.map((k) => (
            <motion.button
              key={k}
              type="button"
              className={"ob-av" + (draft.avatar === k ? " on" : "")}
              aria-label={AVATARS[k].label}
              aria-pressed={draft.avatar === k}
              whileHover={{ y: -2 }}
              whileTap={{ scale: 0.94 }}
              onClick={() => dispatch({ type: "set", patch: { avatar: k } })}
            >
              <AvatarGlyph avatar={k} />
            </motion.button>
          ))}
        </div>
      </div>
    </Slide>
  );
}

function WorldStep({ draft, dispatch, dir }: Props) {
  const toggle = (k: (typeof USE_FOR)[number]) =>
    dispatch({ type: "set", patch: { useFor: draft.useFor.includes(k) ? draft.useFor.filter((x) => x !== k) : [...draft.useFor, k] } });
  return (
    <Slide dir={dir} narrow>
      <span className="ob-pill good">Your world</span>
      <h1>What will you use Fern for?</h1>
      <p className="ob-sub">Pick the areas of your life. They become your lists on the left. Change them any time in Settings.</p>
      <div className="ob-chips">
        {USE_FOR.map((k) => (
          <motion.button key={k} type="button" className={"ob-chip" + (draft.useFor.includes(k) ? " on" : "")} aria-pressed={draft.useFor.includes(k)} whileTap={{ scale: 0.95 }} onClick={() => toggle(k)}>
            {USE_LABEL[k]}
          </motion.button>
        ))}
      </div>
    </Slide>
  );
}

const clock = (minutes: number) => {
  const h = Math.floor(minutes / 60), m = minutes % 60;
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
};
const hours = (minutes: number) => `${minutes / 60} hours`;
const browserZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** The three settings that make Today and Sleep correct from the first day. */
function RhythmStep({ draft, dispatch, dir }: Props) {
  // The server has no browser zone; it reads as empty there and fills in once on the client.
  const detected = useSyncExternalStore(() => () => {}, browserZone, () => "");
  const zone = draft.timeZone || detected;
  const zones = useMemo(() => {
    const all = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [];
    return zone && !all.includes(zone) ? [zone, ...all] : all;
  }, [zone]);
  return (
    <Slide dir={dir} narrow>
      <span className="ob-pill good">Your rhythm</span>
      <h1>When does your day start?</h1>
      <p className="ob-sub">Fern uses these to know when &ldquo;today&rdquo; begins, and to suggest a bedtime. Change any of it later in Settings.</p>
      <div className="ob-group">
        <span className="ob-group-l" id="ob-zone-l">Time zone</span>
        <Choice
          ariaLabel="Time zone" className="w-full max-w-sm" value={zone || null} placeholder="Detecting…"
          onChange={(z) => dispatch({ type: "set", patch: { timeZone: z } })}
          options={zones.map((z) => ({ value: z, label: z.replace(/_/g, " ") }))}
        />
      </div>
      <div className="ob-group" role="group" aria-label="Wake time">
        <span className="ob-group-l">I usually wake up around</span>
        <div className="ob-chips">
          {WAKE_CHOICES.map((m) => (
            <button key={m} type="button" className={"ob-chip" + (draft.wakeMinutes === m ? " on" : "")} aria-pressed={draft.wakeMinutes === m}
              onClick={() => dispatch({ type: "set", patch: { wakeMinutes: m } })}>
              {clock(m)}
            </button>
          ))}
        </div>
      </div>
      <div className="ob-group" role="group" aria-label="Sleep goal">
        <span className="ob-group-l">I want to sleep about</span>
        <div className="ob-chips">
          {SLEEP_CHOICES.map((m) => (
            <button key={m} type="button" className={"ob-chip" + (draft.sleepNeedMinutes === m ? " on" : "")} aria-pressed={draft.sleepNeedMinutes === m}
              onClick={() => dispatch({ type: "set", patch: { sleepNeedMinutes: m } })}>
              {hours(m)}
            </button>
          ))}
        </div>
      </div>
    </Slide>
  );
}

/** Optional, last: the way to let Claude write briefings. Needs no secret, so the command is safe to show. */
function ClaudeStep({ dir }: Props) {
  const origin = useSyncExternalStore(() => () => {}, () => window.location.origin, () => "");
  const command = mcpOAuthCommand(origin || "https://your-fern-address");
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const copy = async () => {
    try { await navigator.clipboard.writeText(command); setState("copied"); } catch { setState("failed"); }
  };
  return (
    <Slide dir={dir} narrow>
      <span className="ob-pill accent">Optional</span>
      <h1 className="ob-h-sm">Let Claude brief you.</h1>
      <p className="ob-sub">
        Connect Claude and ask for a daily briefing. It reads your other apps, like Slack, and writes the summary into Fern.
        You approve access on a Fern page, and you can disconnect any time in Settings.
      </p>
      <div className="ob-cmd">
        <code aria-label="Connect command">{command}</code>
        <button type="button" className="btn btn-s btn-sm" onClick={() => void copy()}>{state === "copied" ? "Copied" : state === "failed" ? "Press Ctrl C" : "Copy"}</button>
      </div>
      <ol className="ob-steps">
        <li>Run this in your terminal.</li>
        <li>In Claude Code type <code>/mcp</code> and choose Authenticate.</li>
        <li>Then say: <b>&ldquo;Summarise my day and save it to Fern&rdquo;</b>.</li>
      </ol>
      <p className="ob-sub ob-skip">Not using Claude Code? Skip this. You can connect any time from Settings.</p>
    </Slide>
  );
}

function StudioStep({ dir }: Props) {
  return (
    <Slide dir={dir}>
      <span className="ob-pill accent">Your studio</span>
      <h1 className="ob-h-sm">Here&rsquo;s what&rsquo;s in Fern.</h1>
      <p className="ob-sub">Ten pages, all in the sidebar. Each one shows a short intro the first time you open it.</p>
      <ul className="ob-studio">
        {SIDEBAR_NAV.map(([k, label, icon]) => (
          <li key={k}>
            <span className="ob-studio-ic">
              <Icon n={icon} />
            </span>
            <div>
              <b>{label}</b>
              <span>{INTROS[k].summary}</span>
            </div>
          </li>
        ))}
      </ul>
    </Slide>
  );
}

export const STEP_VIEW: Record<StepId, (p: Props) => React.ReactNode> = {
  welcome: (p) => <Welcome {...p} />,
  name: (p) => <NameStep {...p} />,
  card: (p) => <CardStep {...p} />,
  world: (p) => <WorldStep {...p} />,
  rhythm: (p) => <RhythmStep {...p} />,
  studio: (p) => <StudioStep {...p} />,
  claude: (p) => <ClaudeStep {...p} />,
};
