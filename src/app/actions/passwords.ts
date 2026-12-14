"use server";

import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import type { NewKeys, WriteResult } from "@/lib/fern/passwords/types";
import { requireUser } from "@/server/session";
import { takeQuota } from "@/server/vault-quota";
import {
  getPasswordVault, createPasswordVault, createPasswordItem, updatePasswordItem,
  deletePasswordItem, rekeyPasswordVault, issueResetGrant, resetPasswordVault,
} from "@/server/passwords";

export async function fetchPasswordVault() {
  const user = await requireUser();
  return getPasswordVault(user.id);
}

export async function setupPasswords(keys: NewKeys): Promise<WriteResult> {
  const user = await requireUser();
  return createPasswordVault(user.id, keys);
}

export async function addPassword(input: Parameters<typeof createPasswordItem>[1]): Promise<WriteResult> {
  const user = await requireUser();
  return createPasswordItem(user.id, input);
}

export async function editPassword(input: Parameters<typeof updatePasswordItem>[1]): Promise<WriteResult> {
  const user = await requireUser();
  return updatePasswordItem(user.id, input);
}

export async function removePassword(input: Parameters<typeof deletePasswordItem>[1]): Promise<WriteResult> {
  const user = await requireUser();
  return deletePasswordItem(user.id, input);
}

export async function rekeyPasswords(input: Parameters<typeof rekeyPasswordVault>[1]): Promise<WriteResult> {
  const user = await requireUser();
  return rekeyPasswordVault(user.id, input);
}

export async function requestPasswordReset(fernPassword?: string): Promise<
  { ok: true; grant: string } | { ok: false; reason: "reauth" | "limited" | "missing" }
> {
  const user = await requireUser();
  if (!await takeQuota(user.id, "pwreset")) return { ok: false, reason: "limited" };
  const requestHeaders = await headers();
  let verified = false;
  if (typeof fernPassword === "string" && fernPassword.length > 0) {
    try {
      const result = await auth.api.verifyPassword({ body: { password: fernPassword }, headers: requestHeaders });
      verified = result.status === true;
    } catch {
      // Wrong credentials are deliberately reported without the authentication provider's error details.
    }
  }
  if (!verified) {
    const session = await auth.api.getSession({ headers: requestHeaders });
    const age = session ? Date.now() - new Date(session.session.createdAt).getTime() : NaN;
    // Session refresh updates updatedAt, never this sign-in timestamp.
    verified = session?.user.id === user.id && age >= 0 && age < 5 * 60_000;
  }
  if (!verified) return { ok: false, reason: "reauth" };
  const grant = await issueResetGrant(user.id);
  return grant ? { ok: true, grant } : { ok: false, reason: "missing" };
}

export async function resetPasswords(input: { grant: string; vaultId: string }): Promise<WriteResult> {
  const user = await requireUser();
  return resetPasswordVault(user.id, input);
}
