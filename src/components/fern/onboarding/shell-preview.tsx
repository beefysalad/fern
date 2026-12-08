"use client";

import { AnimatePresence, motion } from "framer-motion";
import { Icon } from "../icon";
import { FernLogo } from "../logo";
import { LISTS } from "@/lib/fern/data";
import { sidebarSections } from "@/lib/fern/sidebar";
import { LIST_OF, USE_FOR, type UseFor } from "@/lib/fern/onboarding";
import { STEPS, type StepId } from "./flow-state";
import { EASE } from "./motion";


/** A quiet copy of the real sidebar that fills in as the person moves through the steps. */
export function ShellPreview({ step, name, useFor }: { step: StepId; name: string; useFor: UseFor[] }) {
  const shown = STEPS.indexOf(step) >= STEPS.indexOf("name");
  const reveal = (on: boolean, i: number) => ({
    animate: { opacity: on ? 1 : 0, x: on ? 0 : -14 },
    transition: { duration: 0.6, ease: EASE, delay: on ? i * 0.07 : 0 },
  });
  const grow = {
    initial: { opacity: 0, x: -14, height: 0 },
    animate: { opacity: 1, x: 0, height: "auto" },
    exit: { opacity: 0, x: -14, height: 0 },
    transition: { duration: 0.45, ease: EASE },
  };
  return (
    <aside className="side ob-side" aria-hidden="true">
      <div className="ws">
        <FernLogo size={22} withWordmark={false} />
        <span className="lbl">{shown ? name.trim() || "Fern" : "Fern"}</span>
      </div>
      <div className="sgap" />
      {sidebarSections([]).map(({ title, pages }, g) => {
        // Rows reveal one after another across the groups, headers included.
        const before = sidebarSections([]).slice(0, g).reduce((n, s) => n + s.pages.length + 1, 0);
        return (
          <div key={title ?? "top"}>
            {title && (
              <motion.div initial={false} {...reveal(shown, before)}>
                <div className="sgap" />
                <div className="sh">{title}</div>
              </motion.div>
            )}
            {pages.map(([k, label, icon], i) => (
              <motion.div key={k} className={"sbtn" + (k === "today" && shown ? " on" : "")} initial={false} {...reveal(shown, before + i + 1)}>
                <Icon n={icon} />
                <span className="lbl">{label}</span>
              </motion.div>
            ))}
          </div>
        );
      })}
      <div className="sgap" />
      <AnimatePresence initial={false}>
        {useFor.length > 0 && (
          <motion.div key="lists-head" className="ob-collapse" {...grow}>
            <div className="sh">Lists</div>
          </motion.div>
        )}
        {USE_FOR
          .filter((k) => useFor.includes(k))
          .map((k) => (
            <motion.div key={k} className="ob-collapse" {...grow}>
              <div className="sbtn">
                <span className="dot" style={{ background: LISTS[LIST_OF[k]], margin: "0 4px" }} />
                <span className="lbl">{LIST_OF[k]}</span>
              </div>
            </motion.div>
          ))}
      </AnimatePresence>
    </aside>
  );
}
