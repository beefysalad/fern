"use client";

import { useEffect } from "react";
import { syncTimeZone } from "@/app/actions/preferences";

/** Saves the browser's IANA time zone once, while the account still has the UTC default. */
export function TimeZoneSync() {
  useEffect(() => {
    void syncTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone).catch(() => {});
  }, []);
  return null;
}
