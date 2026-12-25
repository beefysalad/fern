"use client";

import { motion } from "framer-motion";
import { Icon } from "../icon";
import { FernLogo } from "../logo";
import { sidebarSections } from "@/lib/fern/sidebar";
import { STEPS, type StepId } from "./flow-state";
import { EASE } from "./motion";


/** A quiet copy of the real sidebar that fills in as the person moves through the steps. */
export function ShellPreview({ step, name }: { step: StepId; name: string }) {
  const shown = STEPS.indexOf(step) >= STEPS.indexOf("name");
  const reveal = (on: boolean, i: number) => ({
    animate: { opacity: on ? 1 : 0, x: on ? 0 : -14 },
    transition: { duration: 0.6, ease: EASE, delay: on ? i * 0.07 : 0 },
  });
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
    </aside>
  );
}
