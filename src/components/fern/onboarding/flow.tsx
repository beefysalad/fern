"use client";

import dynamic from "next/dynamic";
import { useEffect, useReducer, useRef, useState, useSyncExternalStore, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, MotionConfig, motion, useReducedMotion } from "framer-motion";
import { finishOnboarding } from "@/app/actions/onboarding";
import type { Assistant } from "@/lib/fern/assistant";
import { USUAL_LOOK } from "@/lib/fern/home-look";
import { ACCENTS } from "@/lib/fern/onboarding";
import type { Sheet } from "../app/virtual-home/look-controls";
import type { RoomId } from "../app/virtual-home/map";
import { useAssistant } from "../hooks/assistant";
import { useWide } from "../hooks/wide";
import { Icon } from "../icon";
import { FernLogo } from "../logo";
import { flowReducer, initialState, landOn, stepsFor, type StepId } from "./flow-state";
import { sceneFor } from "./home-scene";
import type { StageProps } from "./home-stage";
import { EASE } from "./motion";
import { STEP_VIEW } from "./steps";

/** When the rooms cannot load, the questions go on without them. */
function NoStage({ onSheet }: StageProps) {
  useEffect(() => onSheet("failed"), [onSheet]);
  return <p className="ob-noroom" role="status">Your home could not load. You can go on without it.</p>;
}
const HomeStage = dynamic(() => import("./home-stage").catch(() => ({ default: NoStage })), { ssr: false });

/** After a step appears, Continue waits this long, so the second half of a double click does not skip it. */
const SETTLE = 250;
/** One step on screen. It says when it is there, which is only after the one before it has gone. */
function Slot({ id, onShown, children }: { id: StepId; onShown: (id: StepId, el: HTMLElement) => () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null), tell = useRef(onShown);
  useEffect(() => tell.current(id, box.current!), [id]);
  return <div ref={box} className="ob-slot">{children}</div>;
}

export function OnboardingFlow({ initialName }: { initialName: string }) {
  const [state, dispatch] = useReducer(flowReducer, initialName, initialState);
  const [leaving, setLeaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const [pending, start] = useTransition();
  const router = useRouter();
  const reduced = useReducedMotion();
  const wide = useWide();
  // The server does not know the width. Until the browser says it, neither the home nor its picture loads.
  const known = useSyncExternalStore(() => () => {}, () => true, () => false);
  const { dir, draft, error } = state, step = landOn(state.step, wide), steps = stepsFor(wide);
  const last = step === steps[steps.length - 1];
  const accent = ACCENTS[draft.accent];

  const [sheet, setSheet] = useState<Sheet | "failed">(null);
  const [room, setRoom] = useState<RoomId | null>(null);
  const [seen, setSeen] = useState<readonly RoomId[]>([]);
  const visit = (id: RoomId) => setSeen((all) => (all.includes(id) ? all : [...all, id]));
  const [picked, setPicked] = useState<Assistant | null>(null);
  const [, remember] = useAssistant();

  const submit = () =>
    start(async () => {
      setFailed(false);
      try {
        // The zone shown on the rhythm step is the one saved, even when the dropdown was never touched.
        await finishOnboarding({ ...draft, timeZone: draft.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone });
        setLeaving(true);
        window.setTimeout(() => router.replace("/today"), reduced ? 0 : 450);
      } catch {
        setFailed(true);
      }
    });
  /** The step on screen, and the one whose buttons work: the same step, a moment later. */
  const shown = useRef<StepId | null>(null), ready = useRef<StepId | null>(null);
  const onShown = (id: StepId, el: HTMLElement) => {
    const timer = window.setTimeout(() => { ready.current = id; }, SETTLE), before = shown.current;
    shown.current = id;
    if (before && before !== id) {
      // The keyboard and a screen reader start at the top of the new step.
      el.closest(".ob-body")?.scrollTo(0, 0);
      const title = el.querySelector("h1");
      if (title) title.tabIndex = -1;
      title?.focus({ preventScroll: true });
    }
    return () => window.clearTimeout(timer);
  };
  const move = (type: "next" | "back") => {
    if (ready.current !== step) return;
    setRoom(null);
    dispatch({ type, wide, from: step });
  };
  const advance = () => {
    if (!last) move("next");
    else if (ready.current === step) submit();
  };
  const name = draft.name.trim().split(/\s+/)[0];

  return (
    <MotionConfig reducedMotion="user">
      <div className={"ob-root" + (leaving ? " leaving" : "") + (step === "welcome" ? " first" : "")} style={{ "--ob-accent-l": accent.light, "--ob-accent-d": accent.dark } as React.CSSProperties}>
        <main className="ob-panel" aria-label="Welcome to Fern">
          <header className="ob-top">
            <FernLogo size={28} withWordmark={false} />
            <div className="ob-progress" role="img" aria-label={`Step ${steps.indexOf(step) + 1} of ${steps.length}`}>
              {steps.map((s, i) => <i key={s} className={i <= steps.indexOf(step) ? "on" : ""} />)}
            </div>
          </header>
          <div className="ob-body">
            <AnimatePresence mode="wait" custom={dir} initial={false}>
              <Slot key={step} id={step} onShown={onShown}>
                {STEP_VIEW[step]({
                  draft, dispatch, dir, error, onEnter: advance, wide, sheet,
                  tour: { at: room, seen, go: (id) => { setRoom(id); visit(id); } },
                  assistant: { picked, pick: (a) => { setPicked(a); if (a) remember(a); } },
                })}
              </Slot>
            </AnimatePresence>
          </div>
          <footer className="ob-foot">
            <div>
              {step !== "welcome" && (
                <button type="button" className="btn btn-s" onClick={() => move("back")} disabled={pending || leaving}>
                  <Icon n="back" />
                  Back
                </button>
              )}
            </div>
            <div className="ob-foot-r">
              {failed && <span className="ob-err" role="alert">Something went wrong. Please try again.</span>}
              <button type="button" className="btn btn-p" onClick={advance} disabled={pending || leaving}>
                {step === "welcome" ? (known && !wide ? "Get started" : "Move in") : last ? "Open Today" : "Continue"}
                <Icon n="arrow" />
              </button>
            </div>
          </footer>
        </main>
        <motion.section className="ob-stage" aria-label="Your home" initial={false} animate={{ opacity: known ? 1 : 0 }} transition={{ duration: 0.6, ease: EASE }}>
          {known && wide && (
            <>
              <HomeStage scene={sceneFor(step, draft, picked)} look={draft.homeLook ?? USUAL_LOOK} room={room} open={step === "tour"} onSheet={setSheet} onRoom={visit} onWalk={() => setRoom(null)} />
              <div className="ob-plate">{name ? `${name}'s home` : "Your home"}</div>
              {step === "tour" && <p className="ob-tip">Click a spot to walk there, or click here and use W, A, S, D</p>}
            </>
          )}
          {/* eslint-disable-next-line @next/next/no-img-element -- a small local picture, only for phones */}
          {known && !wide && <img src="/art/virtual-home/house.png" alt="" />}
        </motion.section>
      </div>
    </MotionConfig>
  );
}
