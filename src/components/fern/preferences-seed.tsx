"use client";

import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { seedIfEmpty } from "@/components/query-client";
import { qk } from "@/components/query-keys";
import type { Preferences } from "@/server/preferences";

/** Hands the layout's preference read to the client cache so the first load needs no extra round trip. */
export function PreferencesSeed({ userId, prefs }: { userId: string; prefs: Preferences }) {
  const client = useQueryClient();
  useEffect(() => {
    seedIfEmpty(client, qk.preferences(userId), prefs);
  }, [client, userId, prefs]);
  return null;
}
