"use client";

import { useEffect, useRef } from "react";
import { saveTheme } from "@/app/actions/preferences";
import { DEFAULT_ORDER } from "@/lib/fern/data";
import type { WidgetKey } from "@/lib/fern/types";
import { useFern } from "./store";

type Props = { theme: "SYSTEM" | "LIGHT" | "DARK"; widgetOrder: string[] };

const isWidgetOrder = (o: string[]): o is WidgetKey[] =>
  o.length === DEFAULT_ORDER.length && new Set(o).size === o.length && o.every((k) => (DEFAULT_ORDER as string[]).includes(k));

/**
 * Applies the signed-in account's saved theme and widget order once, then saves theme changes back.
 * Mounted only inside the signed-in app layout, so public pages never call the server.
 */
export function PreferenceSync({ theme, widgetOrder }: Props) {
  const { setOrder } = useFern();
  const known = useRef<string>(theme);

  useEffect(() => {
    if (isWidgetOrder(widgetOrder)) setOrder(widgetOrder);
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
