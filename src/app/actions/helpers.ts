"use server";

import { listHelpers } from "@/server/helpers";
import { requireUser } from "@/server/session";

/** The signed-in person's assistants, for Virtual Home. */
export async function fetchHelpers() {
  const user = await requireUser();
  return listHelpers(user.id);
}
