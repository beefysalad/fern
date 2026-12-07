"use client";

import { useState, type Dispatch, type KeyboardEvent } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { FernLogo } from "../logo";
import { Icon } from "../icon";
import { ACCENT_KEYS, ACCENTS, AVATAR_KEYS, USE_FOR, type OnboardingInput } from "@/lib/fern/onboarding";
import { AVATARS, AvatarGlyph, MemberCard } from "./card";
import { stepVariants } from "./motion";
import { NAME_ERROR, type FlowAction, type StepId } from "./flow-state";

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
          {error || NAME_ERROR}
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

function ComingStep({ draft, dispatch, dir }: Props) {
  const opts = [
    { k: "fresh" as const, icon: "spark" as const, title: "I haven’t used one before", text: "Nothing to bring over. Start fresh." },
    { k: "other" as const, icon: "arrow" as const, title: "I’m coming from another app", text: "We’ll make the switch feel familiar." },
  ];
  return (
    <Slide dir={dir}>
      <span className="ob-pill good">Where you&rsquo;re coming from</span>
      <h1>Have you used a planner before?</h1>
      <p className="ob-sub">So we can make the move to Fern as easy as possible.</p>
      <div className="ob-opts">
        {opts.map((o) => (
          <motion.button
            key={o.k}
            type="button"
            className={"ob-opt" + (draft.comingFrom === o.k ? " on" : "")}
            aria-pressed={draft.comingFrom === o.k}
            whileHover={{ y: -3 }}
            whileTap={{ scale: 0.98 }}
            onClick={() => dispatch({ type: "set", patch: { comingFrom: o.k } })}
          >
            <span className="ob-opt-ic">
              <Icon n={o.icon} />
            </span>
            <b>{o.title}</b>
            <span>{o.text}</span>
          </motion.button>
        ))}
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
      <p className="ob-sub">Pick the areas of your life. Your lists appear on the left as you choose.</p>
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

export const STEP_VIEW: Record<StepId, (p: Props) => React.ReactNode> = {
  welcome: (p) => <Welcome {...p} />,
  name: (p) => <NameStep {...p} />,
  card: (p) => <CardStep {...p} />,
  coming: (p) => <ComingStep {...p} />,
  world: (p) => <WorldStep {...p} />,
};
