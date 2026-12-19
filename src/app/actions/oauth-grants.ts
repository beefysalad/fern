"use server";

import { z } from "zod";
import { disconnectUnusedGrants, listOAuthGrants, revokeOAuthGrant } from "@/server/oauth-grants";
import { requireUser } from "@/server/session";

const idSchema = z.string().min(1).max(128);
const idsSchema = z.array(idSchema).min(1).max(100);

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

/**
 * Disconnect the listed connections that are still unused (checked again on the server). Returns how many went and how
 * many stayed; foreign or missing ids simply count as stayed.
 */
export async function disconnectUnusedAction(ids: string[]): Promise<{ disconnected: number; kept: number }> {
  const user = await requireUser();
  return disconnectUnusedGrants(user.id, idsSchema.parse(ids));
}
