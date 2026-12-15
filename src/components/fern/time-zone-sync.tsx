"use client";

import { useEffect } from "react";
import { syncTimeZone } from "@/app/actions/preferences";
import { useFern } from "./store";

/**
 * Saves the browser's IANA time zone once, while the account still has the UTC default.
 * When that changes the zone, the page data is refreshed so "today" is computed in the right zone.
 */
export function TimeZoneSync() {
  const { requestRefresh } = useFern();
  useEffect(() => {
    void syncTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone)
      .then((changed) => {
        if (changed) requestRefresh();
      })
      .catch(() => {});
  }, [requestRefresh]);
  return null;
}
