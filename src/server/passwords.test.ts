import { randomUUID } from "node:crypto";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { makeUser, resetDb, testDb } from "@/test/db";
import { createKeys, sealEntry } from "@/lib/fern/passwords/crypto";
import { LIMITS, type Entry, type NewKeys } from "@/lib/fern/passwords/types";

vi.mock("@/lib/db", async () => ({ db: (await import("@/test/db")).testDb }));
import {
  createPasswordItem, createPasswordVault, deletePasswordItem, getPasswordVault, issueResetGrant,
  rekeyPasswordVault, resetPasswordVault, updatePasswordItem,
} from "./passwords";

beforeEach(resetDb);

const MASTER = "correct horse battery staple";
const NEW_MASTER = "another long sentence to remember";
const ENTRY: Entry = { name: "Netflix account", password: "s3cret-Netflix-pw!" };

type Fixture = Awaited<ReturnType<typeof createKeys>>;
/** `mine` is epoch 1, `next` replaces it at epoch 2, `theirs` belongs to another account. */
let mine: Fixture, next: Fixture, theirs: Fixture;

beforeAll(async () => {
  const vaultId = randomUUID();
  const make = (id: string, keyEpoch: number, masterPassword: string) =>
    createKeys({ userId: "fixture-user", vaultId: id, keyEpoch, masterPassword });
  [mine, next, theirs] = await Promise.all([
    make(vaultId, 1, MASTER), make(vaultId, 2, NEW_MASTER), make(randomUUID(), 1, MASTER),
  ]);
});

async function sealed(fixture: Fixture, id: string = randomUUID(), entry: Entry = ENTRY, userId = "fixture-user") {
  const { vaultId, keyEpoch } = fixture.keys;
  return { id, ...(await sealEntry(fixture.open, { userId, vaultId, keyEpoch, itemId: id }, entry)) };
}
async function setup(fixture: Fixture = mine): Promise<string> {
  const { id: userId } = await makeUser();
  expect(await createPasswordVault(userId, fixture.keys)).toBe("ok");
  return userId;
}
async function addItem(userId: string, fixture: Fixture = mine) {
  const item = await sealed(fixture);
  const { proof, keyEpoch } = fixture.keys;
  expect(await createPasswordItem(userId, { proof, keyEpoch, ...item })).toBe("ok");
  return item;
}
const rows = async () => ({
  vaults: await testDb.passwordVault.findMany({ orderBy: { userId: "asc" } }),
  items: await testDb.passwordItem.findMany({ orderBy: { id: "asc" } }),
});
const fill = (userId: string, count: number) => testDb.passwordItem.createMany({
  data: Array.from({ length: count }, () => ({
    id: randomUUID(), userId, keyEpoch: 1, revision: 1, iv: "A".repeat(16), ciphertext: "A".repeat(22),
  })),
});

/**
 * Holds the account row until every request is waiting on a lock, so they are sure to overlap.
 * Without this they tend to run one after the other, and a missing lock goes unnoticed.
 */
async function together<T>(userId: string, requests: (() => Promise<T>)[]): Promise<T[]> {
  let running: Promise<T[]> | undefined;
  await testDb.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "user" WHERE "id" = ${userId} FOR UPDATE`;
    running = Promise.all(requests.map((request) => request()));
    await vi.waitFor(async () => {
      const [{ waiting }] = await testDb.$queryRaw<{ waiting: number }[]>`
        SELECT count(*)::int AS waiting FROM pg_stat_activity
        WHERE datname = current_database() AND wait_event_type = 'Lock'`;
      expect(waiting).toBe(requests.length);
    }, { timeout: 3000, interval: 20 });
  });
  return running!;
}

/** A rekey of everything `userId` has stored, from `mine` to `next`. */
async function rekeyInput(userId: string) {
  const stored = await getPasswordVault(userId);
  return {
    proof: mine.keys.proof,
    requestId: randomUUID(),
    vaultRevision: stored!.vault.revision,
    next: next.keys,
    items: await Promise.all(stored!.items.map(async ({ id, revision }) => ({ revision, ...(await sealed(next, id)) }))),
  };
}

describe("passwords: storage rules", () => {
  it("stores and returns a vault, and returns null to another user", async () => {
    const userId = await setup();
    const item = await addItem(userId);
    const { id: other } = await makeUser();
    const { proof, ...record } = mine.keys;
    expect(proof).toBeTruthy();
    // Exact equality: neither the proof hash nor the reset grant may travel.
    expect(await getPasswordVault(userId)).toStrictEqual({
      vault: { ...record, revision: 1 },
      items: [{ ...item, keyEpoch: 1, revision: 1 }],
    });
    expect(await getPasswordVault(other)).toBeNull();
  });

  it("creates, updates and deletes an item with the right proof", async () => {
    const userId = await setup();
    const { id } = await addItem(userId);
    const { proof } = mine.keys;
    const changed = await sealed(mine, id, { name: "Netflix", password: "changed" });
    expect(await updatePasswordItem(userId, { proof, keyEpoch: 1, revision: 1, ...changed })).toBe("ok");
    expect((await getPasswordVault(userId))!.items).toStrictEqual([{ ...changed, keyEpoch: 1, revision: 2 }]);
    expect(await deletePasswordItem(userId, { proof, id, keyEpoch: 1, revision: 2 })).toBe("ok");
    expect((await getPasswordVault(userId))!.items).toEqual([]);
  });

  it("denies every write with a wrong proof and changes nothing", async () => {
    const userId = await setup();
    const { id } = await addItem(userId);
    const input = await rekeyInput(userId);
    const before = await rows();
    const proof = theirs.keys.proof;
    const fresh = await sealed(mine);
    expect(await createPasswordItem(userId, { proof, keyEpoch: 1, ...fresh })).toBe("denied");
    expect(await updatePasswordItem(userId, { proof, keyEpoch: 1, revision: 1, ...(await sealed(mine, id)) })).toBe("denied");
    expect(await deletePasswordItem(userId, { proof, id, keyEpoch: 1, revision: 1 })).toBe("denied");
    expect(await rekeyPasswordVault(userId, { ...input, proof })).toBe("denied");
    expect(await createPasswordVault(userId, { ...mine.keys, proof })).toBe("exists");
    expect(await rows()).toStrictEqual(before);
  });

  it("another user with their own valid proof cannot touch my item", async () => {
    const userId = await setup();
    const { id } = await addItem(userId);
    const other = await setup(theirs);
    const before = await rows();
    const { proof } = theirs.keys;
    const forged = await sealed(theirs, id);
    expect(await updatePasswordItem(other, { proof, keyEpoch: 1, revision: 1, ...forged })).toBe("missing");
    expect(await deletePasswordItem(other, { proof, id, keyEpoch: 1, revision: 1 })).toBe("missing");
    expect(await createPasswordItem(other, { proof, keyEpoch: 1, ...forged })).toBe("exists");
    expect(await rows()).toStrictEqual(before);
  });

  it("answers missing to every write from an account without a vault", async () => {
    const { id: userId } = await makeUser();
    const { proof } = mine.keys;
    const item = await sealed(mine);
    expect(await createPasswordItem(userId, { proof, keyEpoch: 1, ...item })).toBe("missing");
    expect(await updatePasswordItem(userId, { proof, keyEpoch: 1, revision: 1, ...item })).toBe("missing");
    expect(await deletePasswordItem(userId, { proof, id: item.id, keyEpoch: 1, revision: 1 })).toBe("missing");
    expect(await rekeyPasswordVault(userId, {
      proof, requestId: randomUUID(), vaultRevision: 1, next: next.keys, items: [],
    })).toBe("missing");
    expect(await issueResetGrant(userId)).toBeNull();
    expect(await rows()).toEqual({ vaults: [], items: [] });
  });

  it("refuses a stale revision and a stale key epoch", async () => {
    const userId = await setup();
    const { id } = await addItem(userId);
    const before = await rows();
    const { proof } = mine.keys;
    const changed = await sealed(mine, id);
    expect(await updatePasswordItem(userId, { proof, keyEpoch: 1, revision: 2, ...changed })).toBe("stale");
    expect(await deletePasswordItem(userId, { proof, id, keyEpoch: 1, revision: 2 })).toBe("stale");
    expect(await updatePasswordItem(userId, { proof, keyEpoch: 2, revision: 1, ...changed })).toBe("stale");
    expect(await deletePasswordItem(userId, { proof, id, keyEpoch: 2, revision: 1 })).toBe("stale");
    expect(await createPasswordItem(userId, { proof, keyEpoch: 2, ...(await sealed(mine)) })).toBe("stale");
    expect(await rows()).toStrictEqual(before);
  });

  it("refuses the 501st item, including two concurrent creates at 499", async () => {
    const userId = await setup();
    await fill(userId, LIMITS.items - 1);
    const { proof } = mine.keys;
    const [a, b] = [await sealed(mine), await sealed(mine)];
    const results = await together(userId, [a, b].map((item) => () => createPasswordItem(userId, { proof, keyEpoch: 1, ...item })));
    expect(results.toSorted()).toEqual(["full", "ok"]);
    expect(await testDb.passwordItem.count({ where: { userId } })).toBe(LIMITS.items);
    expect(await createPasswordItem(userId, { proof, keyEpoch: 1, ...(await sealed(mine)) })).toBe("full");
    // A retry of the create that got in is still recognised when the account is full.
    const winner = results[0] === "ok" ? a : b;
    expect(await createPasswordItem(userId, { proof, keyEpoch: 1, ...winner })).toBe("ok");
    expect(await testDb.passwordItem.count({ where: { userId } })).toBe(LIMITS.items);
  });

  it("treats repeated setup, create, rekey and reset as already done", async () => {
    const userId = await setup();
    expect(await createPasswordVault(userId, mine.keys)).toBe("ok");
    expect(await createPasswordVault(userId, theirs.keys)).toBe("exists");
    expect(await createPasswordVault(userId, { ...theirs.keys, proof: mine.keys.proof })).toBe("exists");

    const item = await addItem(userId);
    const { proof } = mine.keys;
    const before = await rows();
    expect(await createPasswordItem(userId, { proof, keyEpoch: 1, ...item })).toBe("ok");
    // The same id with other ciphertext never overwrites.
    expect(await createPasswordItem(userId, { proof, keyEpoch: 1, ...(await sealed(mine, item.id)) })).toBe("exists");
    expect(await rows()).toStrictEqual(before);

    const input = await rekeyInput(userId);
    expect(await rekeyPasswordVault(userId, input)).toBe("ok");
    const rekeyed = await rows();
    expect(await rekeyPasswordVault(userId, input)).toBe("ok");
    expect(await rows()).toStrictEqual(rekeyed);

    const grant = (await issueResetGrant(userId))!;
    const reset = { grant, vaultId: mine.keys.vaultId };
    expect(await resetPasswordVault(userId, reset)).toBe("ok");
    expect(await resetPasswordVault(userId, reset)).toBe("ok");
    expect(await rows()).toEqual({ vaults: [], items: [] });
  });

  it("refuses the same rekey request id with different next keys", async () => {
    const userId = await setup();
    await addItem(userId);
    const input = await rekeyInput(userId);
    expect(await rekeyPasswordVault(userId, input)).toBe("ok");
    const before = await rows();
    for (const next of [
      { ...input.next, proof: theirs.keys.proof },
      { ...input.next, keyEpoch: input.next.keyEpoch + 1 },
      { ...input.next, vaultId: randomUUID() },
    ]) {
      expect(await rekeyPasswordVault(userId, { ...input, next })).toBe("stale");
    }
    expect(await rows()).toStrictEqual(before);
  });

  it("rekey is refused as stale when an item was added after it was prepared, and keeps all items", async () => {
    const userId = await setup();
    await addItem(userId);
    const input = await rekeyInput(userId);
    await addItem(userId);
    const before = await rows();
    expect(await rekeyPasswordVault(userId, input)).toBe("stale");
    expect(await rows()).toStrictEqual(before);
    expect(before.items).toHaveLength(2);
  });

  it("refuses a rekey that does not match what is stored", async () => {
    const userId = await setup();
    const { id } = await addItem(userId);
    await addItem(userId);
    const input = await rekeyInput(userId);
    const before = await rows();
    const [first, second] = input.items;
    for (const changed of [
      { vaultRevision: 2 },
      { next: { ...next.keys, keyEpoch: 1 } },
      { next: { ...next.keys, keyEpoch: 3 } },
      { next: { ...next.keys, vaultId: randomUUID() } },
      { items: [first] },
      { items: [first, { ...second, id: randomUUID() }] },
      { items: [first, { ...second, revision: 2 }] },
    ]) {
      expect(await rekeyPasswordVault(userId, { ...input, ...changed })).toBe("stale");
    }
    expect(await rekeyPasswordVault(userId, { ...input, items: [first, first] })).toBe("invalid");
    // An item edited after preparing is stale too.
    const edited = await sealed(mine, id);
    expect(await updatePasswordItem(userId, { proof: mine.keys.proof, keyEpoch: 1, revision: 1, ...edited })).toBe("ok");
    expect(await rekeyPasswordVault(userId, input)).toBe("stale");
    expect((await rows()).vaults).toStrictEqual(before.vaults);
  });

  it("rekey is all or nothing when one item payload is invalid", async () => {
    const userId = await setup();
    await addItem(userId);
    await addItem(userId);
    const input = await rekeyInput(userId);
    const before = await rows();
    const items = [input.items[0], { ...input.items[1], ciphertext: "A".repeat(1400) }];
    expect(await rekeyPasswordVault(userId, { ...input, items })).toBe("invalid");
    expect(await rows()).toStrictEqual(before);
  });

  it("after rekey the old proof is denied", async () => {
    const userId = await setup();
    const { id } = await addItem(userId);
    const createdAt = (await rows()).items[0].createdAt;
    await issueResetGrant(userId);
    const input = await rekeyInput(userId);
    expect(await rekeyPasswordVault(userId, input)).toBe("ok");

    const { proof: newProof, ...record } = next.keys;
    expect(await getPasswordVault(userId)).toStrictEqual({
      vault: { ...record, revision: 2 },
      items: [{ id, iv: input.items[0].iv, ciphertext: input.items[0].ciphertext, keyEpoch: 2, revision: 2 }],
    });
    const stored = await rows();
    expect(stored.items[0].createdAt).toStrictEqual(createdAt);
    expect(stored.vaults[0]).toMatchObject({
      lastRekeyId: input.requestId, resetGrantHash: null, resetGrantRevision: null, resetGrantExpiresAt: null,
    });

    const { proof } = mine.keys;
    expect(await createPasswordItem(userId, { proof, keyEpoch: 2, ...(await sealed(next)) })).toBe("denied");
    expect(await updatePasswordItem(userId, { proof, keyEpoch: 2, revision: 2, ...(await sealed(next, id)) })).toBe("denied");
    expect(await deletePasswordItem(userId, { proof, id, keyEpoch: 2, revision: 2 })).toBe("denied");
    expect(await rekeyPasswordVault(userId, { ...input, requestId: randomUUID() })).toBe("denied");
    expect(await rows()).toStrictEqual(stored);
    expect(await deletePasswordItem(userId, { proof: newProof, id, keyEpoch: 2, revision: 2 })).toBe("ok");
  });

  it("reset needs a live grant: wrong, expired, reused and pre-change grants are denied", async () => {
    const userId = await setup();
    await addItem(userId);
    const { vaultId } = mine.keys;
    const reset = (grant: string) => resetPasswordVault(userId, { grant, vaultId });
    const wrong = "A".repeat(43);

    // No grant issued yet.
    expect(await reset(wrong)).toBe("denied");
    const grant = (await issueResetGrant(userId))!;
    expect(grant).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(await reset(wrong)).toBe("denied");

    const [{ resetGrantExpiresAt, resetGrantHash }] = (await rows()).vaults;
    expect(resetGrantHash).not.toBe(grant);
    expect(resetGrantExpiresAt!.getTime() - Date.now()).toBeGreaterThan(290_000);
    expect(resetGrantExpiresAt!.getTime() - Date.now()).toBeLessThanOrEqual(300_000);

    // Another account cannot spend my grant on its own vault or on mine.
    const other = await setup(theirs);
    expect(await resetPasswordVault(other, { grant, vaultId: theirs.keys.vaultId })).toBe("denied");
    expect(await resetPasswordVault(other, { grant, vaultId })).toBe("ok");
    expect((await rows()).vaults).toHaveLength(2);

    await testDb.passwordVault.update({ where: { userId }, data: { resetGrantExpiresAt: new Date(Date.now() - 1) } });
    expect(await reset(grant)).toBe("denied");

    const preChange = (await issueResetGrant(userId))!;
    await testDb.passwordVault.update({ where: { userId }, data: { revision: 2 } });
    expect(await reset(preChange)).toBe("denied");
    expect(await rekeyPasswordVault(userId, await rekeyInput(userId))).toBe("ok");
    expect(await reset(preChange)).toBe("denied");
    expect((await rows()).items).toHaveLength(1);

    // Reused: the grant that reset one vault does nothing to its replacement.
    const spent = (await issueResetGrant(userId))!;
    expect(await reset(spent)).toBe("ok");
    expect(await testDb.passwordItem.count({ where: { userId } })).toBe(0);
    const replacement = (await createKeys({ userId, vaultId: randomUUID(), keyEpoch: 1, masterPassword: MASTER })).keys;
    expect(await createPasswordVault(userId, replacement)).toBe("ok");
    expect(await resetPasswordVault(userId, { grant: spent, vaultId: replacement.vaultId })).toBe("denied");
    expect(await getPasswordVault(userId)).not.toBeNull();
  });

  it("a replayed old reset cannot delete a newly created vault", async () => {
    const userId = await setup();
    const old = { grant: (await issueResetGrant(userId))!, vaultId: mine.keys.vaultId };
    expect(await resetPasswordVault(userId, old)).toBe("ok");
    expect(await createPasswordVault(userId, theirs.keys)).toBe("ok");
    await addItem(userId, theirs);
    await issueResetGrant(userId);
    const before = await rows();
    expect(await resetPasswordVault(userId, old)).toBe("ok");
    expect(await rows()).toStrictEqual(before);
  });

  it("never stores a plaintext name, password or master password", async () => {
    const { id: userId } = await makeUser();
    const fixture = await createKeys({ userId, vaultId: randomUUID(), keyEpoch: 1, masterPassword: MASTER });
    const item = await sealed(fixture, randomUUID(), ENTRY, userId);
    const { proof } = fixture.keys;
    expect(await createPasswordVault(userId, fixture.keys)).toBe("ok");
    expect(await createPasswordItem(userId, { proof, keyEpoch: 1, ...item })).toBe("ok");
    const grant = (await issueResetGrant(userId))!;
    const stored = JSON.stringify(await rows());
    expect(stored).toContain(item.ciphertext);
    for (const secret of [ENTRY.name, ENTRY.password, MASTER, fixture.recoveryKey, proof, grant]) {
      expect(stored).not.toContain(secret);
    }
  });

  it("refuses malformed input as invalid and writes nothing", async () => {
    const userId = await setup();
    const item = await addItem(userId);
    const { id: fresh } = await makeUser();
    const before = await rows();
    const { proof } = mine.keys;
    const keys = mine.keys;
    for (const bad of [
      { ...keys, extra: 1 },
      { ...keys, iterations: LIMITS.iterations - 1 },
      { ...keys, iterations: LIMITS.iterationsMax + 1 },
      { ...keys, formatVersion: 2 },
      { ...keys, keyEpoch: 0 },
      { ...keys, vaultId: "a\0b" },
      { ...keys, masterSalt: "A".repeat(21) },
      { ...keys, masterWrap: { ...keys.masterWrap, extra: "" } },
      { ...keys, recoveryWrap: { iv: keys.recoveryWrap.iv, data: "=".repeat(64) } },
      { ...keys, proof: "" },
      null,
    ]) {
      expect(await createPasswordVault(fresh, bad as NewKeys)).toBe("invalid");
    }
    const create = { proof, keyEpoch: 1, ...(await sealed(mine)) };
    for (const bad of [
      { ...create, userId: fresh },
      { ...create, id: "" },
      { ...create, id: "x".repeat(65) },
      { ...create, iv: "A".repeat(17) },
      // 1,025 bytes.
      { ...create, ciphertext: "A".repeat(1367) },
      // Shorter than the authentication tag.
      { ...create, ciphertext: "A".repeat(20) },
      { ...create, ciphertext: "not base64url!".repeat(3) },
    ]) {
      expect(await createPasswordItem(userId, bad as typeof create)).toBe("invalid");
    }
    const target = { proof, id: item.id, keyEpoch: 1, revision: 1 };
    expect(await updatePasswordItem(userId, { ...target, iv: item.iv, ciphertext: "A".repeat(1367) })).toBe("invalid");
    expect(await deletePasswordItem(userId, { ...target, revision: 1.5 })).toBe("invalid");
    expect(await rekeyPasswordVault(userId, {
      proof, requestId: "", vaultRevision: 1, next: next.keys, items: [],
    })).toBe("invalid");
    expect(await resetPasswordVault(userId, { grant: "short", vaultId: keys.vaultId })).toBe("invalid");
    expect(await rows()).toStrictEqual(before);

    // Exactly 1,024 bytes of ciphertext is allowed.
    expect(await createPasswordItem(userId, { ...create, ciphertext: "A".repeat(1366) })).toBe("ok");
  });
});
