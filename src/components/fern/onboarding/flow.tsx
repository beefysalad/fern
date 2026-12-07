"use client";

import { useReducer, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, MotionConfig, motion, useReducedMotion } from "framer-motion";
import { finishOnboarding } from "@/app/actions/onboarding";
import { ACCENTS } from "@/lib/fern/onboarding";
import { Icon } from "../icon";
import { flowReducer, initialState, STEPS } from "./flow-state";
import { EASE } from "./motion";
import { ShellPreview } from "./shell-preview";
import { STEP_VIEW } from "./steps";

export function OnboardingFlow({ initialName }: { initialName: string }) {
  const [state, dispatch] = useReducer(flowReducer, initialName, initialState);
  const [leaving, setLeaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const [pending, start] = useTransition();
  const router = useRouter();
  const reduced = useReducedMotion();
  const { step, dir, draft, error } = state;
  const last = step === STEPS[STEPS.length - 1];
  const progress = (STEPS.indexOf(step) + 1) / STEPS.length;
  const accent = ACCENTS[draft.accent];

  const submit = () =>
    start(async () => {
      setFailed(false);
      try {
        await finishOnboarding(draft);
        setLeaving(true);
        window.setTimeout(() => router.replace("/today"), reduced ? 0 : 450);
      } catch {
        setFailed(true);
      }
    });
  const advance = () => (last ? submit() : dispatch({ type: "next" }));

  return (
    <MotionConfig reducedMotion="user">
    <div
      className="ob-root"
      style={{ "--ob-accent-l": accent.light, "--ob-accent-d": accent.dark } as React.CSSProperties}
    >
      <ShellPreview step={step} name={draft.name} useFor={draft.useFor} />
      <main className="ob-main">
        <motion.section
          className="ob-card"
          initial={reduced ? false : { opacity: 0, y: 18, scale: 0.985 }}
          animate={leaving ? { opacity: 0, y: -10, scale: 0.98 } : { opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: leaving ? 0.4 : 0.7, ease: EASE }}
          aria-label="Welcome to Fern"
        >
          <motion.div className="ob-progress" animate={{ scaleX: progress }} initial={false} transition={{ duration: 0.6, ease: EASE }} />
          <div className="ob-body">
            <AnimatePresence mode="wait" custom={dir} initial={false}>
              <div key={step} className="ob-slot">
                {STEP_VIEW[step]({ draft, dispatch, dir, error, onEnter: advance })}
              </div>
            </AnimatePresence>
          </div>
          <footer className="ob-foot">
            <div>
              {step !== "welcome" && (
                <motion.button type="button" className="btn btn-s" whileTap={{ scale: 0.97 }} onClick={() => dispatch({ type: "back" })} disabled={pending}>
                  <Icon n="back" />
                  Back
                </motion.button>
              )}
            </div>
            <div className="ob-foot-r">
              {failed && (
                <span className="ob-err" role="alert">
                  Something went wrong. Please try again.
                </span>
              )}
              {step === "coming" && (
                <button type="button" className="btn btn-s" onClick={() => dispatch({ type: "skip" })}>
                  Skip
                </button>
              )}
              <motion.button type="button" className="btn btn-p" whileTap={{ scale: 0.97 }} onClick={advance} disabled={pending || leaving}>
                {step === "welcome" ? "Get started" : last ? "Open Fern" : "Continue"}
                <Icon n="arrow" />
              </motion.button>
            </div>
          </footer>
        </motion.section>
      </main>
    </div>
    </MotionConfig>
  );
}
