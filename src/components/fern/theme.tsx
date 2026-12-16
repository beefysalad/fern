"use client";

import { useSyncExternalStore } from "react";
import { Icon } from "./icon";
import { curTheme, originOf, setTheme } from "./theme-dom";

function subscribe(cb: () => void) {
  const mo = new MutationObserver(cb);
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  const mq = matchMedia("(prefers-color-scheme: dark)");
  mq.addEventListener("change", cb);
  return () => {
    mo.disconnect();
    mq.removeEventListener("change", cb);
  };
}

export function ThemeToggle() {
  const dark = useSyncExternalStore(subscribe, () => curTheme() === "dark", () => false);
  return (
    <button
      className="icon-btn theme-btn"
      aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
      aria-pressed={dark}
      onClick={(e) => setTheme(dark ? "light" : "dark", originOf(e))}
    >
      <span className={"ti ti-sun" + (dark ? "" : " on")}>
        <Icon n="sun" />
      </span>
      <span className={"ti ti-moon" + (dark ? " on" : "")}>
        <Icon n="moon" />
      </span>
    </button>
  );
}
