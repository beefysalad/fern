"use server";

import { requireUser } from "@/server/session";
import { getPreferences } from "@/server/preferences";

export async function fetchAccountPreferences() {
  const user = await requireUser();
  return getPreferences(user.id);
}
