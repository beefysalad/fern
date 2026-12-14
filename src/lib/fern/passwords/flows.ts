import { fetchPasswordVault, setupPasswords } from "@/app/actions/passwords";
import type {
  addPassword, editPassword, rekeyPasswords, removePassword,
} from "@/app/actions/passwords";
import { createKeys, masterPasswordProblem, openEntry, sealEntry, unlockWithRecovery } from "./crypto";
import type { Unlocked } from "./session";
import type { Entry, ItemRecord, NewKeys, WriteResult } from "./types";

export type PasswordsApi = {
  load: typeof fetchPasswordVault;
  setup: typeof setupPasswords;
  add: typeof addPassword;
  edit: typeof editPassword;
  remove: typeof removePassword;
  rekey: typeof rekeyPasswords;
};
export type Row = Entry & { id: string; revision: number };
type Prepared = { recoveryKey: string; confirm(typed: string): Promise<WriteResult | "mismatch"> };

function checkMaster(password: string): void {
  const problem = masterPasswordProblem(password);
  if (problem) throw new Error(`Cannot use this master password: ${problem}`);
}

/** Verify the whole recovery key by actually opening its wrap, never by a suffix or string comparison. */
function confirmation(
  userId: string, keys: NewKeys, recoveryKey: string, write: () => Promise<WriteResult>, load: PasswordsApi["load"],
): Prepared {
  return {
    recoveryKey,
    async confirm(typed) {
      try {
        const opened = await unlockWithRecovery(userId, keys, typed);
        if (opened.proof !== keys.proof) return "mismatch";
      } catch {
        return "mismatch";
      }
      // No automatic retries: the caller keeps this prepared operation after an ambiguous response.
      try {
        return await write();
      } catch (error) {
        // A rejected response is not evidence that the transaction failed. Reconcile without replaying it.
        try {
          const stored = await load();
          if (stored.userId === userId && stored.vault?.vaultId === keys.vaultId && stored.vault.keyEpoch === keys.keyEpoch
            && stored.vault.masterWrap.data === keys.masterWrap.data) return "ok";
        } catch {
          // Keep the original error when neither response can establish the outcome.
        }
        throw error;
      }
    },
  };
}

export async function prepareSetup(userId: string, masterPassword: string): Promise<Prepared> {
  checkMaster(masterPassword);
  const { keys, recoveryKey } = await createKeys({ userId, vaultId: crypto.randomUUID(), keyEpoch: 1, masterPassword });
  return confirmation(userId, keys, recoveryKey, () => setupPasswords(keys, userId), fetchPasswordVault);
}

export async function openRows(u: Unlocked, items: ItemRecord[]): Promise<{ rows: Row[]; unreadable: number }> {
  const rows: Row[] = [];
  let unreadable = 0;
  for (const item of items) {
    if (item.keyEpoch !== u.vault.keyEpoch) { unreadable++; continue; }
    try {
      const entry = await openEntry(u, {
        userId: u.userId, vaultId: u.vault.vaultId, keyEpoch: u.vault.keyEpoch, itemId: item.id,
      }, item);
      rows.push({ ...entry, id: item.id, revision: item.revision });
    } catch {
      unreadable++;
    }
  }
  rows.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  return { rows, unreadable };
}

/**
 * Keep newId for the lifetime of a new-entry submission, including retries; "exists" means reload.
 * No background retries are scheduled. Once an entry is deleted its old create must never be replayed.
 */
export async function saveEntry(api: PasswordsApi, u: Unlocked, entry: Entry, existing?: Row, newId?: string): Promise<WriteResult> {
  const id = existing?.id ?? newId ?? crypto.randomUUID();
  const { keyEpoch, vaultId } = u.vault;
  const sealed = await sealEntry(u, { userId: u.userId, vaultId, keyEpoch, itemId: id }, entry);
  const input = { proof: u.proof, id, keyEpoch, ...sealed };
  return existing ? api.edit({ ...input, revision: existing.revision }) : api.add(input);
}

export async function prepareRekey(api: PasswordsApi, u: Unlocked, newMasterPassword: string): Promise<Prepared | "stale"> {
  checkMaster(newMasterPassword);
  const snapshot = await api.load();
  // Another account's data (a stale tab) or no vault at all: never rekey under the wrong id.
  if (snapshot.userId !== u.userId || !snapshot.vault || snapshot.vault.vaultId !== u.vault.vaultId || snapshot.vault.keyEpoch !== u.vault.keyEpoch
    || snapshot.vault.revision !== u.vault.revision) return "stale";
  const { rows, unreadable } = await openRows(u, snapshot.items);
  if (unreadable) return "stale";
  const { keys, open, recoveryKey } = await createKeys({
    userId: u.userId, vaultId: u.vault.vaultId, keyEpoch: u.vault.keyEpoch + 1, masterPassword: newMasterPassword,
  });
  const items = await Promise.all(rows.map(async ({ id, revision, name, password }) => ({
    id, revision,
    ...await sealEntry(open, { userId: u.userId, vaultId: keys.vaultId, keyEpoch: keys.keyEpoch, itemId: id }, { name, password }),
  })));
  // Generated once per prepared key set, never per confirmation or network retry.
  const input: Parameters<PasswordsApi["rekey"]>[0] = {
    proof: u.proof, requestId: crypto.randomUUID(), vaultRevision: snapshot.vault.revision, next: keys, items,
  };
  return confirmation(u.userId, keys, recoveryKey, () => api.rekey(input), api.load);
}
