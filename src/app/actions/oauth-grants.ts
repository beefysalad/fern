"use server";

import { z } from "zod";
import { listOAuthGrants, revokeOAuthGrant } from "@/server/oauth-grants";
import { requireUser } from "@/server/session";

const idSchema = z.string().min(1).max(128);

/** The apps the signed-in user has connected over OAuth. */
export async function fetchGrantsAction() {
  const user = await requireUser();
  return listOAuthGrants(user.id);
}

/** Disconnect one of the caller's own apps. False means there was no such grant of theirs (nothing is said about other users'). */
export async function revokeGrantAction(grantId: string): Promise<boolean> {
  const user = await requireUser();
  return revokeOAuthGrant(user.id, idSchema.parse(grantId));
}
