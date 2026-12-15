// Storage rules for Passwords, and its authorisation boundary. The server holds ciphertext only:
// it never decrypts, and it never logs what it is given.
import "server-only";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { LIMITS, type ItemRecord, type NewKeys, type VaultRecord, type WriteResult } from "@/lib/fern/passwords/types";

type Tx = Prisma.TransactionClient;

const GRANT_BYTES = 32;
const GRANT_MS = 5 * 60_000;
const INT_MAX = 2_147_483_647;

/** Unpadded base64url of exactly `bytes` bytes. */
const encoded = (bytes: number) => z.string().regex(new RegExp(`^[A-Za-z0-9_-]{${Math.ceil((bytes * 4) / 3)}}$`));
/** Ids are made in the browser. */
const id = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
const counter = z.number().int().min(1).max(INT_MAX);
const proof = encoded(32);
const iv = encoded(12);
/** At least the 16-byte tag, at most `LIMITS.ciphertextBytes`. */
const ciphertext = z.string().regex(/^[A-Za-z0-9_-]+$/)
  .min(22).max(Math.ceil((LIMITS.ciphertextBytes * 4) / 3))
  .refine((text) => text.length % 4 !== 1);
const wrap = z.strictObject({ iv, data: encoded(48) });

const keysSchema = z.strictObject({
  vaultId: id,
  formatVersion: z.literal(1),
  keyEpoch: counter,
  iterations: z.number().int().min(LIMITS.iterations).max(LIMITS.iterationsMax),
  masterSalt: encoded(16),
  recoverySalt: encoded(16),
  masterWrap: wrap,
  recoveryWrap: wrap,
  proof,
});
const createSchema = z.strictObject({ proof, id, keyEpoch: counter, iv, ciphertext });
const updateSchema = createSchema.extend({ revision: counter });
const deleteSchema = z.strictObject({ proof, id, keyEpoch: counter, revision: counter });
const rekeySchema = z.strictObject({
  proof,
  requestId: id,
  vaultRevision: counter,
  next: keysSchema,
  items: z.array(z.strictObject({ id, revision: counter, iv, ciphertext })).max(LIMITS.items)
    .refine((items) => new Set(items.map((item) => item.id)).size === items.length),
});
const resetSchema = z.strictObject({ grant: encoded(GRANT_BYTES), vaultId: id });

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");
/** `hash` is a stored SHA-256 hex digest, so both sides are always the same length. */
const matches = (secret: string, hash: string) => timingSafeEqual(Buffer.from(sha256(secret)), Buffer.from(hash));

/** The columns a set of keys is stored in. */
const keyColumns = ({ masterWrap, recoveryWrap, proof, ...keys }: z.infer<typeof keysSchema>) => ({
  ...keys,
  masterIv: masterWrap.iv,
  masterData: masterWrap.data,
  recoveryIv: recoveryWrap.iv,
  recoveryData: recoveryWrap.data,
  proofHash: sha256(proof),
});

/** One account's writes run one at a time, so every check below still holds when it writes. */
function locked<T>(userId: string, write: (tx: Tx) => Promise<T>): Promise<T> {
  return db.$transaction(async (tx) => {
    const owned = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "user" WHERE "id" = ${userId} FOR UPDATE`;
    if (!owned.length) throw new Error("User not found");
    return write(tx);
  });
}

/** The vault, once the proof and the key epoch of a write have been accepted. */
async function authorised(tx: Tx, userId: string, input: { proof: string; keyEpoch: number }) {
  const vault = await tx.passwordVault.findUnique({ where: { userId } });
  if (!vault) return "missing";
  if (!matches(input.proof, vault.proofHash)) return "denied";
  return vault.keyEpoch === input.keyEpoch ? vault : "stale";
}

export async function getPasswordVault(userId: string): Promise<{ vault: VaultRecord; items: ItemRecord[] } | null> {
  // One snapshot: a rekey between the two reads would pair old keys with new items.
  const [row, items] = await db.$transaction([
    db.passwordVault.findUnique({ where: { userId } }),
    db.passwordItem.findMany({
      where: { userId },
      select: { id: true, keyEpoch: true, revision: true, iv: true, ciphertext: true },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    }),
  ], { isolationLevel: "RepeatableRead" });
  if (!row) return null;
  // Listed one by one: the proof hash and the reset grant stay on the server.
  const vault: VaultRecord = {
    vaultId: row.vaultId,
    formatVersion: row.formatVersion as 1,
    keyEpoch: row.keyEpoch,
    revision: row.revision,
    iterations: row.iterations,
    masterSalt: row.masterSalt,
    recoverySalt: row.recoverySalt,
    masterWrap: { iv: row.masterIv, data: row.masterData },
    recoveryWrap: { iv: row.recoveryIv, data: row.recoveryData },
  };
  return { vault, items };
}

export async function createPasswordVault(userId: string, keys: NewKeys): Promise<WriteResult> {
  const parsed = keysSchema.safeParse(keys);
  if (!parsed.success) return "invalid";
  const next = parsed.data;
  return locked(userId, async (tx) => {
    const vault = await tx.passwordVault.findUnique({ where: { userId } });
    if (vault) return vault.vaultId === next.vaultId && matches(next.proof, vault.proofHash) ? "ok" : "exists";
    await tx.passwordVault.create({ data: { userId, revision: 1, ...keyColumns(next) } });
    return "ok";
  });
}

export async function createPasswordItem(
  userId: string,
  input: { proof: string; id: string; keyEpoch: number; iv: string; ciphertext: string },
): Promise<WriteResult> {
  const parsed = createSchema.safeParse(input);
  if (!parsed.success) return "invalid";
  const { proof, ...item } = parsed.data;
  try {
    return await locked(userId, async (tx): Promise<WriteResult> => {
      const vault = await authorised(tx, userId, { proof, keyEpoch: item.keyEpoch });
      if (typeof vault === "string") return vault;
      const existing = await tx.passwordItem.findUnique({ where: { id: item.id } });
      if (existing) {
        const retry = existing.userId === userId && existing.keyEpoch === item.keyEpoch
          && existing.iv === item.iv && existing.ciphertext === item.ciphertext;
        return retry ? "ok" : "exists";
      }
      if (await tx.passwordItem.count({ where: { userId } }) >= LIMITS.items) return "full";
      await tx.passwordItem.create({ data: { ...item, userId, revision: 1 } });
      return "ok";
    });
  } catch (error) {
    // Ids are unique across accounts, and another account's lock does not hold this one back.
    if ((error as { code?: unknown }).code === "P2002") return "exists";
    throw error;
  }
}

export async function updatePasswordItem(
  userId: string,
  input: { proof: string; id: string; keyEpoch: number; revision: number; iv: string; ciphertext: string },
): Promise<WriteResult> {
  const parsed = updateSchema.safeParse(input);
  if (!parsed.success) return "invalid";
  const { id, revision, iv, ciphertext } = parsed.data;
  return locked(userId, async (tx) => {
    const vault = await authorised(tx, userId, parsed.data);
    if (typeof vault === "string") return vault;
    const item = await tx.passwordItem.findFirst({ where: { id, userId } });
    if (!item) return "missing";
    if (item.revision !== revision) return "stale";
    await tx.passwordItem.update({ where: { id, userId }, data: { iv, ciphertext, revision: revision + 1 } });
    return "ok";
  });
}

export async function deletePasswordItem(
  userId: string,
  input: { proof: string; id: string; keyEpoch: number; revision: number },
): Promise<WriteResult> {
  const parsed = deleteSchema.safeParse(input);
  if (!parsed.success) return "invalid";
  const { id, revision } = parsed.data;
  return locked(userId, async (tx) => {
    const vault = await authorised(tx, userId, parsed.data);
    if (typeof vault === "string") return vault;
    const item = await tx.passwordItem.findFirst({ where: { id, userId } });
    if (!item) return "missing";
    if (item.revision !== revision) return "stale";
    await tx.passwordItem.delete({ where: { id, userId } });
    return "ok";
  });
}

/** Replaces the keys and every item together. */
export async function rekeyPasswordVault(
  userId: string,
  input: {
    proof: string; requestId: string; vaultRevision: number;
    next: NewKeys; items: { id: string; revision: number; iv: string; ciphertext: string }[];
  },
): Promise<WriteResult> {
  const parsed = rekeySchema.safeParse(input);
  if (!parsed.success) return "invalid";
  const { proof, requestId, vaultRevision, next, items } = parsed.data;
  return locked(userId, async (tx) => {
    const vault = await tx.passwordVault.findUnique({ where: { userId } });
    if (!vault) return "missing";
    // Before the proof: a retry still carries the one this request replaced.
    if (vault.lastRekeyId === requestId) {
      return matches(next.proof, vault.proofHash) && vault.keyEpoch === next.keyEpoch && vault.vaultId === next.vaultId
        ? "ok" : "stale";
    }
    if (!matches(proof, vault.proofHash)) return "denied";
    if (vault.revision !== vaultRevision || next.vaultId !== vault.vaultId || next.keyEpoch !== vault.keyEpoch + 1) {
      return "stale";
    }
    const stored = await tx.passwordItem.findMany({ where: { userId }, select: { id: true, revision: true, createdAt: true } });
    const sent = new Map(items.map((item) => [item.id, item]));
    // The same items at the same revisions, or something would be lost or overwritten.
    if (stored.length !== items.length || stored.some((item) => sent.get(item.id)?.revision !== item.revision)) {
      return "stale";
    }
    await tx.passwordItem.deleteMany({ where: { userId } });
    // Rewritten in two statements, however many items there are.
    await tx.passwordItem.createMany({
      data: stored.map(({ id, revision, createdAt }) => {
        const { iv, ciphertext } = sent.get(id)!;
        return { id, userId, createdAt, keyEpoch: next.keyEpoch, revision: revision + 1, iv, ciphertext };
      }),
    });
    await tx.passwordVault.update({
      where: { userId },
      data: {
        ...keyColumns(next),
        revision: vaultRevision + 1,
        lastRekeyId: requestId,
        resetGrantHash: null,
        resetGrantRevision: null,
        resetGrantExpiresAt: null,
      },
    });
    return "ok";
  });
}

/**
 * A 5 minute, single-use permission to delete the vault without its proof; null when there is none.
 * The caller must have just re-authenticated the person.
 */
export async function issueResetGrant(userId: string): Promise<string | null> {
  return locked(userId, async (tx) => {
    const vault = await tx.passwordVault.findUnique({ where: { userId } });
    if (!vault) return null;
    const grant = randomBytes(GRANT_BYTES).toString("base64url");
    await tx.passwordVault.update({
      where: { userId },
      data: {
        resetGrantHash: sha256(grant),
        resetGrantRevision: vault.revision,
        resetGrantExpiresAt: new Date(Date.now() + GRANT_MS),
      },
    });
    return grant;
  });
}

export async function resetPasswordVault(userId: string, input: { grant: string; vaultId: string }): Promise<WriteResult> {
  const parsed = resetSchema.safeParse(input);
  if (!parsed.success) return "invalid";
  const { grant, vaultId } = parsed.data;
  return locked(userId, async (tx) => {
    const vault = await tx.passwordVault.findFirst({ where: { userId, vaultId } });
    // Already gone. A newer vault has another id and is left alone.
    if (!vault) return "ok";
    const live = vault.resetGrantHash !== null && matches(grant, vault.resetGrantHash)
      && vault.resetGrantRevision === vault.revision
      && vault.resetGrantExpiresAt !== null && vault.resetGrantExpiresAt.getTime() > Date.now();
    if (!live) return "denied";
    await tx.passwordItem.deleteMany({ where: { userId } });
    await tx.passwordVault.delete({ where: { userId } });
    return "ok";
  });
}
