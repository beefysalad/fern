import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeUser, resetDb, testDb } from "@/test/db";
import { createKeys, unlockWithPassword, unlockWithRecovery } from "./crypto";
import type { Unlocked } from "./session";
import type { ItemRecord, LoadedVault, VaultRecord } from "./types";

vi.mock("@/lib/db", async () => ({ db: (await import("@/test/db")).testDb }));
const action = vi.hoisted(() => ({ setupPasswords: vi.fn(), fetchPasswordVault: vi.fn() }));
vi.mock("@/app/actions/passwords", () => action);
import {
  createPasswordVault, createPasswordItem, updatePasswordItem, deletePasswordItem, getPasswordVault, rekeyPasswordVault,
} from "@/server/passwords";
import { openRows, prepareRekey, prepareSetup, saveEntry, type PasswordsApi } from "./flows";

const MASTER = "correct horse battery staple";
const NEXT = "another long sentence to remember";
const entry = { name: "Private email name", password: "Private-email-password!" };

/** What fetchPasswordVault returns for this account. */
async function loadFor(userId: string): Promise<LoadedVault> {
  const stored = await getPasswordVault(userId);
  return { userId, vault: stored?.vault ?? null, items: stored?.items ?? [] };
}
/** A load that must have found a vault. */
async function stored(api: PasswordsApi): Promise<{ vault: VaultRecord; items: ItemRecord[] }> {
  const loaded = await api.load();
  if (!loaded.vault) throw new Error("No vault");
  return { vault: loaded.vault, items: loaded.items };
}

beforeEach(async () => { await resetDb(); action.setupPasswords.mockReset(); action.fetchPasswordVault.mockReset(); });

async function fixture() {
  const { id: userId } = await makeUser();
  const made = await createKeys({ userId, vaultId: crypto.randomUUID(), keyEpoch: 1, masterPassword: MASTER });
  expect(await createPasswordVault(userId, made.keys)).toBe("ok");
  const api: PasswordsApi = {
    load: vi.fn(() => loadFor(userId)),
    setup: vi.fn((keys) => createPasswordVault(userId, keys)),
    add: vi.fn((input) => createPasswordItem(userId, input)),
    edit: vi.fn((input) => updatePasswordItem(userId, input)),
    remove: vi.fn((input) => deletePasswordItem(userId, input)),
    rekey: vi.fn((input) => rekeyPasswordVault(userId, input)),
  };
  const u: Unlocked = { ...made.open, userId, vault: (await stored(api)).vault };
  return { userId, made, api, u };
}

describe("password flows", () => {
  it("setup sends nothing until the full recovery key is typed back", async () => {
    action.setupPasswords.mockResolvedValue("ok");
    const pending = await prepareSetup("owner", MASTER);
    expect(action.setupPasswords).not.toHaveBeenCalled();
    expect(await pending.confirm(pending.recoveryKey.split("-").at(-1)!)).toBe("mismatch");
    const other = await createKeys({ userId: "owner", vaultId: "other", keyEpoch: 1, masterPassword: MASTER });
    expect(await pending.confirm(other.recoveryKey)).toBe("mismatch");
    expect(action.setupPasswords).not.toHaveBeenCalled();
    expect(await pending.confirm(pending.recoveryKey.toLowerCase().replaceAll("-", " "))).toBe("ok");
    const [keys, forUserId] = action.setupPasswords.mock.calls[0];
    // The server refuses setup unless this is still the signed-in account.
    expect(forUserId).toBe("owner");
    expect((await unlockWithRecovery("owner", keys, pending.recoveryKey)).proof).toBe(keys.proof);
    expect((await unlockWithPassword("owner", keys, MASTER)).proof).toBe(keys.proof);
    expect(JSON.stringify(keys)).not.toContain(MASTER);
    expect(JSON.stringify(keys)).not.toContain(pending.recoveryKey);
  });

  it("validates master passwords in both setup and rekey before sending anything", async () => {
    const { api, u } = await fixture();
    for (const password of ["short", "password1234", "a".repeat(129)]) {
      await expect(prepareSetup(u.userId, password)).rejects.toThrow();
      await expect(prepareRekey(api, u, password)).rejects.toThrow();
    }
    expect(action.setupPasswords).not.toHaveBeenCalled();
    expect(api.rekey).not.toHaveBeenCalled();
  });

  it("saves and edits encrypted entries and opens rows sorted by name", async () => {
    const { api, u } = await fixture();
    expect(await saveEntry(api, u, entry)).toBe("ok");
    expect(await saveEntry(api, u, { name: "AAA", password: "second" })).toBe("ok");
    const first = await openRows(u, (await stored(api)).items);
    expect(first.unreadable).toBe(0);
    expect(first.rows.map((r) => r.name)).toEqual(["AAA", entry.name]);
    expect(await saveEntry(api, u, { name: "BBB", password: "edited" }, first.rows[0])).toBe("ok");
    expect((await openRows(u, (await stored(api)).items)).rows[0]).toMatchObject({ name: "BBB", password: "edited", revision: 2 });
    for (const method of [api.add, api.edit]) {
      const payloads = JSON.stringify(vi.mocked(method).mock.calls);
      for (const text of [entry.name, entry.password, "AAA", "second", "BBB", "edited", MASTER]) expect(payloads).not.toContain(text);
    }
  });

  it("keeps a supplied create id across retries, and leaves exists for the caller to reload", async () => {
    const { api, u } = await fixture();
    const newId = crypto.randomUUID();
    expect(await saveEntry(api, u, entry, undefined, newId)).toBe("ok");
    expect(await saveEntry(api, u, entry, undefined, newId)).toBe("exists");
    expect((await stored(api)).items.map((item) => item.id)).toEqual([newId]);
    expect(api.add).toHaveBeenCalledTimes(2);
    // There is no queued or automatic create retry to resurrect a deleted item.
    expect(await api.remove({ proof: u.proof, id: newId, keyEpoch: 1, revision: 1 })).toBe("ok");
    await Promise.resolve();
    expect((await stored(api)).items).toEqual([]);
    expect(api.add).toHaveBeenCalledTimes(2);
  });

  it("rekey keeps every entry and retires the old password and recovery key", async () => {
    const { api, u, made } = await fixture();
    await saveEntry(api, u, entry);
    await saveEntry(api, u, { name: "Bank", password: "bank-password" });
    const before = (await openRows(u, (await stored(api)).items)).rows;
    const pending = await prepareRekey(api, u, NEXT);
    expect(pending).not.toBe("stale");
    if (pending === "stale") throw new Error("Unexpected stale");
    expect(api.rekey).not.toHaveBeenCalled();
    expect(await pending.confirm("not the whole key")).toBe("mismatch");
    expect(api.rekey).not.toHaveBeenCalled();
    expect(await pending.confirm(pending.recoveryKey)).toBe("ok");
    const after = (await stored(api));
    const opened = await unlockWithPassword(u.userId, after.vault, NEXT);
    expect((await unlockWithRecovery(u.userId, after.vault, pending.recoveryKey)).proof).toBe(opened.proof);
    const rows = (await openRows({ ...opened, userId: u.userId, vault: after.vault }, after.items)).rows;
    expect(rows.map(({ revision, ...row }) => ({ ...row, revision: revision - 1 }))).toEqual(before);
    await expect(unlockWithPassword(u.userId, after.vault, MASTER)).rejects.toThrow();
    await expect(unlockWithRecovery(u.userId, after.vault, made.recoveryKey)).rejects.toThrow();
    const payload = JSON.stringify(vi.mocked(api.rekey).mock.calls);
    for (const text of [MASTER, NEXT, made.recoveryKey, pending.recoveryKey, entry.name, entry.password]) expect(payload).not.toContain(text);
  });

  it("a failed request leaves the old password working, and retrying succeeds with the same request id and keys", async () => {
    const { api, u } = await fixture();
    await saveEntry(api, u, entry);
    const pending = await prepareRekey(api, u, NEXT);
    if (pending === "stale") throw new Error("Unexpected stale");
    vi.mocked(api.rekey).mockRejectedValueOnce(new Error("offline"));
    await expect(pending.confirm(pending.recoveryKey)).rejects.toThrow("offline");
    expect((await unlockWithPassword(u.userId, (await stored(api)).vault, MASTER)).proof).toBe(u.proof);
    expect(await pending.confirm(pending.recoveryKey)).toBe("ok");
    expect(vi.mocked(api.rekey).mock.calls[0]).toEqual(vi.mocked(api.rekey).mock.calls[1]);
    // A lost response after the server commit can also be retried safely.
    expect(await pending.confirm(pending.recoveryKey)).toBe("ok");
    expect(vi.mocked(api.rekey).mock.calls[1]).toEqual(vi.mocked(api.rekey).mock.calls[2]);
  });

  it("an unreadable or wrong-epoch item is counted, and blocks rekey", async () => {
    const { api, u, userId } = await fixture();
    await saveEntry(api, u, entry);
    const [item] = (await stored(api)).items;
    const damaged: ItemRecord = { ...item, ciphertext: "A".repeat(item.ciphertext.length) };
    expect(await openRows(u, [damaged, { ...item, keyEpoch: 2 }])).toEqual({ rows: [], unreadable: 2 });
    await testDb.passwordItem.update({ where: { id: item.id }, data: { ciphertext: damaged.ciphertext } });
    expect(await prepareRekey(api, u, NEXT)).toBe("stale");
    expect(api.rekey).not.toHaveBeenCalled();
    expect(await testDb.passwordItem.count({ where: { userId } })).toBe(1);
  });

  it("recognises setup that committed before its response was lost", async () => {
    const { id: userId } = await makeUser();
    action.setupPasswords.mockImplementation(async (keys) => {
      expect(await createPasswordVault(userId, keys)).toBe("ok");
      throw new Error("response lost");
    });
    action.fetchPasswordVault.mockImplementation(() => loadFor(userId));
    const prepared = await prepareSetup(userId, MASTER);
    expect(await prepared.confirm(prepared.recoveryKey)).toBe("ok");
    const stored = (await getPasswordVault(userId))!;
    expect((await unlockWithRecovery(userId, stored.vault, prepared.recoveryKey)).proof).toBe(
      (await unlockWithPassword(userId, stored.vault, MASTER)).proof,
    );
    expect(action.setupPasswords).toHaveBeenCalledTimes(1);
    expect(action.fetchPasswordVault).toHaveBeenCalledTimes(1);
  });

  it("recognises rekey that committed before its response was lost", async () => {
    const { api, u } = await fixture();
    await saveEntry(api, u, entry);
    const prepared = await prepareRekey(api, u, NEXT);
    if (prepared === "stale") throw new Error("Unexpected stale");
    vi.mocked(api.rekey).mockImplementationOnce(async (input) => {
      expect(await rekeyPasswordVault(u.userId, input)).toBe("ok");
      throw new Error("response lost");
    });
    expect(await prepared.confirm(prepared.recoveryKey)).toBe("ok");
    const after = await stored(api);
    const open = await unlockWithPassword(u.userId, after.vault, NEXT);
    expect((await openRows({ ...open, userId: u.userId, vault: after.vault }, after.items)).rows).toMatchObject([entry]);
    expect(api.rekey).toHaveBeenCalledTimes(1);
  });

  it("does not claim success when reconciliation fails or the loaded keys differ", async () => {
    const { api, u } = await fixture();
    const prepared = await prepareRekey(api, u, NEXT);
    if (prepared === "stale") throw new Error("Unexpected stale");
    const original = new Error("write outcome unknown");
    vi.mocked(api.rekey).mockRejectedValue(original);
    // Old epoch, missing vault and failed reload must all preserve the write error.
    await expect(prepared.confirm(prepared.recoveryKey)).rejects.toBe(original);
    vi.mocked(api.load).mockResolvedValueOnce({ userId: u.userId, vault: null, items: [] });
    await expect(prepared.confirm(prepared.recoveryKey)).rejects.toBe(original);
    vi.mocked(api.load).mockRejectedValueOnce(new Error("reload failed"));
    await expect(prepared.confirm(prepared.recoveryKey)).rejects.toBe(original);

    // Matching ids/epoch are insufficient: the master wrapper must match too.
    const sent = vi.mocked(api.rekey).mock.calls[0][0].next;
    vi.mocked(api.load).mockResolvedValueOnce({
      userId: u.userId, vault: { ...sent, revision: 2, masterWrap: { ...sent.masterWrap, data: "different" } }, items: [],
    });
    await expect(prepared.confirm(prepared.recoveryKey)).rejects.toBe(original);
    vi.mocked(api.load).mockResolvedValueOnce({ userId: u.userId, vault: { ...sent, revision: 2, vaultId: "different" }, items: [] });
    // The right keys, but loaded for another account (a stale tab): not this write.
    vi.mocked(api.load).mockResolvedValueOnce({ userId: "someone-else", vault: { ...sent, revision: 2 }, items: [] });
    await expect(prepared.confirm(prepared.recoveryKey)).rejects.toBe(original);
    await expect(prepared.confirm(prepared.recoveryKey)).rejects.toBe(original);
  });

  it("refuses rekey when the loaded vault has changed, and never treats load failure as empty", async () => {
    const { api, u } = await fixture();
    const loaded = (await stored(api));
    for (const vault of [{ ...loaded.vault, keyEpoch: 2 }, { ...loaded.vault, vaultId: "other" }, { ...loaded.vault, revision: 2 }]) {
      vi.mocked(api.load).mockResolvedValueOnce({ userId: u.userId, vault, items: [] });
      expect(await prepareRekey(api, u, NEXT)).toBe("stale");
    }
    vi.mocked(api.load).mockResolvedValueOnce({ userId: u.userId, vault: null, items: [] });
    expect(await prepareRekey(api, u, NEXT)).toBe("stale");
    // Another account signed in since this tab unlocked.
    vi.mocked(api.load).mockResolvedValueOnce({ ...(await api.load()), userId: "someone-else" });
    expect(await prepareRekey(api, u, NEXT)).toBe("stale");
    vi.mocked(api.load).mockRejectedValueOnce(new Error("offline"));
    await expect(prepareRekey(api, u, NEXT)).rejects.toThrow("offline");
    expect(api.rekey).not.toHaveBeenCalled();
  });
});
