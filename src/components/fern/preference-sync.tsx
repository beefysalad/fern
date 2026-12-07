"use client";

import { useEffect, useRef } from "react";
import { saveTheme } from "@/app/actions/preferences";
import { normalizeWidgetOrder } from "@/lib/fern/data";
import { useFern } from "./store";

type Props = { theme: "SYSTEM" | "LIGHT" | "DARK"; widgetOrder: string[] };

/**
 * Applies the signed-in account's saved theme and widget order once, then saves theme changes back.
 * Mounted only inside the signed-in app layout, so public pages never call the server.
 */
export function PreferenceSync({ theme, widgetOrder }: Props) {
  const { setOrder } = useFern();
  const known = useRef<string>(theme);

  useEffect(() => {
    setOrder(normalizeWidgetOrder(widgetOrder));
    const root = document.documentElement;
    if (theme !== "SYSTEM") {
      root.dataset.theme = theme.toLowerCase();
      try {
        localStorage.setItem("db-theme", theme.toLowerCase());
      } catch {}
    }
    const observer = new MutationObserver(() => {
      const next = root.dataset.theme === "dark" ? "DARK" : root.dataset.theme === "light" ? "LIGHT" : null;
      if (!next) {
        // "System" clears data-theme; Settings saves that choice itself, so just stay in step.
        known.current = "SYSTEM";
        return;
      }
      if (next === known.current) return;
      known.current = next;
      void saveTheme(next).catch(() => {});
    });
    observer.observe(root, { attributes: true, attributeFilter: ["data-theme"] });
    return () => observer.disconnect();
  }, [theme, widgetOrder, setOrder]);

  return null;
}
