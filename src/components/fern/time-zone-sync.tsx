"use client";

import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { syncTimeZone } from "@/app/actions/preferences";
import { useFern } from "./store";
import { qk } from "@/components/query-keys";

/**
 * Saves the browser's IANA time zone once, while the account still has the UTC default.
 * When that changes the zone, the page data is refreshed so "today" is computed in the right zone.
 */
export function TimeZoneSync() {
  const { requestRefresh } = useFern();
  const qc = useQueryClient();
  useEffect(() => {
    void syncTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone)
      .then((changed) => {
        if (changed) {
          requestRefresh();
          // client hooks derive the account day from these preferences; do not wait for their next poll
          void qc.invalidateQueries({ queryKey: qk.preferences("").slice(0, 1) });
        }
      })
      .catch(() => {});
  }, [requestRefresh, qc]);
  return null;
}
