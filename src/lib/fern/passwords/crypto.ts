// Browser-side encryption for Passwords. Stored data depends on every byte here:
// changing a label, the field order or the padding needs a new format version.
import { LIMITS, type Entry, type KeyRecord, type NewKeys, type Wrap } from "./types";

/** `key` is the vault key, non-extractable. `proof` authorises writes. */
export type OpenVault = { key: CryptoKey; proof: string };

/** Wrong secret, damage or unsupported bounds. Never carries anything that was decrypted. */
export class UnlockError extends Error {
  name = "UnlockError";
  constructor(message = "Could not unlock") {
    super(message);
  }
}

type EntryIds = { userId: string; vaultId: string; keyEpoch: number; itemId: string };
type Purpose = "master" | "recovery";
type Bytes = Uint8Array<ArrayBuffer>;

const RECOVERY_INFO = "fern-passwords/v1/recovery";
const PROOF_INFO = "fern-passwords/v1/proof";
const SALT_BYTES = 16;
const IV_BYTES = 12;
const KEY_BYTES = 32;
const TAG_BYTES = 16;
const RECOVERY_BYTES = 20;
const PAD_BYTES = 256;

const utf8 = new TextEncoder();
const random = (length: number) => crypto.getRandomValues(new Uint8Array(length));
const codePoints = (text: string) => [...text].length;

/** Each field: uint32 big-endian byte length, then its UTF-8 bytes. */
export function encodeFields(fields: string[]): Bytes {
  const parts = fields.map((field) => utf8.encode(field));
  const out = new Uint8Array(parts.reduce((total, part) => total + 4 + part.length, 0));
  const view = new DataView(out.buffer);
  let at = 0;
  for (const part of parts) {
    view.setUint32(at, part.length);
    out.set(part, at + 4);
    at += 4 + part.length;
  }
  return out;
}

const toBase64Url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");

/** Decodes a stored value and insists on its exact size. */
function fromBase64Url(text: unknown, length?: number): Bytes {
  if (typeof text !== "string" || !/^[A-Za-z0-9_-]*$/.test(text) || text.length % 4 === 1) {
    throw new UnlockError();
  }
  const binary = atob(text.replaceAll("-", "+").replaceAll("_", "/"));
  if (length !== undefined && binary.length !== length) throw new UnlockError();
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

// ---------------------------------------------------------------- limits

const COMMON_PASSWORDS = new Set([
  "password1234",
  "123456789012",
  "qwertyuiop12",
  "passwordpassword",
  "iloveyou1234",
  "qwerty123456",
  "password123!",
  "letmein12345",
  "welcome12345",
  "adminadmin12",
]);

/** False for a lone UTF-16 surrogate, which UTF-8 encoding would silently turn into U+FFFD. */
const wellFormed = (text: string) => !/\p{Cs}/u.test(text);

/** A master password with a lone surrogate reports "common": it cannot be used as typed. */
export function masterPasswordProblem(password: string): "short" | "long" | "common" | null {
  if (!wellFormed(password)) return "common";
  const normal = password.normalize("NFC");
  const length = codePoints(normal);
  if (length < LIMITS.masterMin) return "short";
  if (length > LIMITS.masterMax) return "long";
  if (COMMON_PASSWORDS.has(normal.toLowerCase()) || new Set(normal).size === 1) return "common";
  return null;
}

/** The padded-to-be plaintext of an entry. */
const entryBytes = (entry: Entry) => utf8.encode(JSON.stringify({ n: entry.name, p: entry.password }));

export function entryProblem(entry: Entry): "name" | "password" | "too-big" | null {
  // Saved as UTF-8, a lone surrogate would come back as U+FFFD: a different password than the one typed.
  if (!wellFormed(entry.name)) return "name";
  if (!wellFormed(entry.password)) return "password";
  const name = codePoints(entry.name);
  if (name < 1 || name > LIMITS.name) return "name";
  const password = codePoints(entry.password);
  if (password < 1 || password > LIMITS.password) return "password";
  // 768 is a multiple of the pad size, so an entry that fits still fits once padded.
  return entryBytes(entry).length > LIMITS.plaintextBytes ? "too-big" : null;
}

// ---------------------------------------------------------------- recovery key

/** Crockford base32: no I, L, O or U. */
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

const SHA256_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

const rotate = (x: number, by: number) => (x >>> by) | (x << (32 - by));

/**
 * First 32 bits of SHA-256, for inputs of one block (at most 55 bytes).
 * Web Crypto only hashes asynchronously and parseRecoveryKey is synchronous;
 * this is the typo checksum and protects nothing.
 */
function sha256Head(input: Uint8Array): number {
  const block = new Uint8Array(64);
  block.set(input);
  block[input.length] = 0x80;
  const view = new DataView(block.buffer);
  view.setUint32(60, input.length * 8);
  const w = Array.from({ length: 16 }, (_, i) => view.getUint32(i * 4));
  for (let i = 16; i < 64; i++) {
    const s0 = rotate(w[i - 15], 7) ^ rotate(w[i - 15], 18) ^ (w[i - 15] >>> 3);
    const s1 = rotate(w[i - 2], 17) ^ rotate(w[i - 2], 19) ^ (w[i - 2] >>> 10);
    w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
  }
  const start = 0x6a09e667;
  let [a, b, c, d, e, f, g, h] = [start, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  for (let i = 0; i < 64; i++) {
    const t1 = (h + (rotate(e, 6) ^ rotate(e, 11) ^ rotate(e, 25)) + ((e & f) ^ (~e & g)) + SHA256_K[i] + w[i]) | 0;
    const t2 = ((rotate(a, 2) ^ rotate(a, 13) ^ rotate(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
    [h, g, f, e, d, c, b, a] = [g, f, e, (d + t1) | 0, c, b, a, (t1 + t2) | 0];
  }
  return (start + a) >>> 0;
}

/** Four characters from the first 20 bits of the hash. */
function checksum(secret: Uint8Array): string {
  const head = sha256Head(secret);
  return [27, 22, 17, 12].map((shift) => ALPHABET[(head >>> shift) & 31]).join("");
}

/** 20 bytes as 32 characters plus the checksum, in 9 groups of 4. */
function formatRecoveryKey(secret: Uint8Array): string {
  let text = "";
  let buffer = 0;
  let bits = 0;
  for (const byte of secret) {
    buffer = ((buffer << 8) | byte) & 0xfff;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      text += ALPHABET[(buffer >>> bits) & 31];
    }
  }
  return (text + checksum(secret)).match(/.{4}/g)!.join("-");
}

/** The 20 secret bytes, or null for a bad length, character or checksum. */
export function parseRecoveryKey(text: string): Bytes | null {
  const clean = text.toUpperCase().replace(/[\s-]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
  if (clean.length !== 36 || [...clean].some((c) => !ALPHABET.includes(c))) return null;
  const secret = new Uint8Array(RECOVERY_BYTES);
  let buffer = 0;
  let bits = 0;
  let at = 0;
  for (const c of clean.slice(0, 32)) {
    buffer = ((buffer << 5) | ALPHABET.indexOf(c)) & 0xfff;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      secret[at++] = (buffer >>> bits) & 0xff;
    }
  }
  return checksum(secret) === clean.slice(32) ? secret : null;
}

// ---------------------------------------------------------------- keys

const gcm = (iv: Bytes, additionalData: Bytes): AesGcmParams => ({
  name: "AES-GCM",
  iv,
  additionalData,
  tagLength: TAG_BYTES * 8,
});

const wrapAad = (purpose: Purpose, userId: string, record: Pick<KeyRecord, "vaultId" | "keyEpoch" | "iterations">) =>
  encodeFields(["fern-pw", "1", "wrap", purpose, userId, record.vaultId, String(record.keyEpoch), String(record.iterations)]);

const itemAad = ({ userId, vaultId, keyEpoch, itemId }: EntryIds) =>
  encodeFields(["fern-pw", "1", "item", userId, vaultId, String(keyEpoch), itemId]);

async function masterWrappingKey(password: string, salt: Bytes, iterations: number): Promise<CryptoKey> {
  const bytes = utf8.encode(password.normalize("NFC"));
  const base = await crypto.subtle.importKey("raw", bytes, "PBKDF2", false, ["deriveKey"]);
  bytes.fill(0);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations },
    base,
    { name: "AES-GCM", length: KEY_BYTES * 8 },
    false,
    ["encrypt", "decrypt"],
  );
}

const hkdf = (salt: Bytes, info: string): HkdfParams => ({ name: "HKDF", hash: "SHA-256", salt, info: utf8.encode(info) });

async function recoveryWrappingKey(secret: Bytes, salt: Bytes): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey("raw", secret, "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    hkdf(salt, RECOVERY_INFO),
    base,
    { name: "AES-GCM", length: KEY_BYTES * 8 },
    false,
    ["encrypt", "decrypt"],
  );
}

/** Turns the raw vault key into its usable form and wipes the raw bytes. */
async function openVault(raw: Bytes): Promise<OpenVault> {
  try {
    const key = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
    const base = await crypto.subtle.importKey("raw", raw, "HKDF", false, ["deriveBits"]);
    const proof = await crypto.subtle.deriveBits(hkdf(new Uint8Array(0), PROOF_INFO), base, 256);
    return { key, proof: toBase64Url(new Uint8Array(proof)) };
  } finally {
    raw.fill(0);
  }
}

async function wrap(wrappingKey: CryptoKey, raw: Bytes, additionalData: Bytes): Promise<Wrap> {
  const iv = random(IV_BYTES);
  const data = await crypto.subtle.encrypt(gcm(iv, additionalData), wrappingKey, raw);
  return { iv: toBase64Url(iv), data: toBase64Url(new Uint8Array(data)) };
}

async function unwrap(wrappingKey: CryptoKey, wrapped: Wrap, additionalData: Bytes): Promise<OpenVault> {
  const iv = fromBase64Url(wrapped?.iv, IV_BYTES);
  const data = fromBase64Url(wrapped?.data, KEY_BYTES + TAG_BYTES);
  let raw: ArrayBuffer;
  try {
    raw = await crypto.subtle.decrypt(gcm(iv, additionalData), wrappingKey, data);
  } catch {
    throw new UnlockError();
  }
  return openVault(new Uint8Array(raw));
}

/** Stored parameters come from the server: check them before any key derivation. */
function checkBounds({ formatVersion, iterations }: KeyRecord): void {
  const supported =
    formatVersion === 1 &&
    Number.isInteger(iterations) &&
    iterations >= LIMITS.iterations &&
    iterations <= LIMITS.iterationsMax;
  if (!supported) throw new UnlockError("Unsupported vault format");
}

export async function createKeys(args: {
  userId: string;
  vaultId: string;
  keyEpoch: number;
  masterPassword: string;
}): Promise<{ keys: NewKeys; open: OpenVault; recoveryKey: string }> {
  const { userId, vaultId, keyEpoch, masterPassword } = args;
  const params = { vaultId, keyEpoch, iterations: LIMITS.iterations };
  const masterSalt = random(SALT_BYTES);
  const recoverySalt = random(SALT_BYTES);
  const secret = random(RECOVERY_BYTES);
  const vaultKey = random(KEY_BYTES);
  try {
    const masterWrap = await wrap(
      await masterWrappingKey(masterPassword, masterSalt, params.iterations),
      vaultKey,
      wrapAad("master", userId, params),
    );
    const recoveryWrap = await wrap(
      await recoveryWrappingKey(secret, recoverySalt),
      vaultKey,
      wrapAad("recovery", userId, params),
    );
    const open = await openVault(vaultKey);
    const keys: NewKeys = {
      ...params,
      formatVersion: 1,
      masterSalt: toBase64Url(masterSalt),
      recoverySalt: toBase64Url(recoverySalt),
      masterWrap,
      recoveryWrap,
      proof: open.proof,
    };
    return { keys, open, recoveryKey: formatRecoveryKey(secret) };
  } finally {
    vaultKey.fill(0);
    secret.fill(0);
  }
}

export async function unlockWithPassword(userId: string, record: KeyRecord, password: string): Promise<OpenVault> {
  checkBounds(record);
  const salt = fromBase64Url(record.masterSalt, SALT_BYTES);
  const wrappingKey = await masterWrappingKey(password, salt, record.iterations);
  return unwrap(wrappingKey, record.masterWrap, wrapAad("master", userId, record));
}

export async function unlockWithRecovery(userId: string, record: KeyRecord, recoveryKey: string): Promise<OpenVault> {
  checkBounds(record);
  const salt = fromBase64Url(record.recoverySalt, SALT_BYTES);
  const secret = parseRecoveryKey(recoveryKey);
  if (!secret) throw new UnlockError();
  let wrappingKey: CryptoKey;
  try {
    wrappingKey = await recoveryWrappingKey(secret, salt);
  } finally {
    secret.fill(0);
  }
  return unwrap(wrappingKey, record.recoveryWrap, wrapAad("recovery", userId, record));
}

// ---------------------------------------------------------------- entries

export async function sealEntry(open: OpenVault, ids: EntryIds, entry: Entry): Promise<{ iv: string; ciphertext: string }> {
  const problem = entryProblem(entry);
  if (problem) throw new Error(`Cannot save this entry: ${problem}`);
  const json = entryBytes(entry);
  // Trailing spaces are still valid JSON, and hide how long the values are.
  const plaintext = new Uint8Array(Math.ceil(json.length / PAD_BYTES) * PAD_BYTES).fill(0x20);
  plaintext.set(json);
  const iv = random(IV_BYTES);
  const sealed = await crypto.subtle.encrypt(gcm(iv, itemAad(ids)), open.key, plaintext);
  return { iv: toBase64Url(iv), ciphertext: toBase64Url(new Uint8Array(sealed)) };
}

export async function openEntry(
  open: OpenVault,
  ids: EntryIds,
  sealed: { iv: string; ciphertext: string },
): Promise<Entry> {
  const iv = fromBase64Url(sealed.iv, IV_BYTES);
  const data = fromBase64Url(sealed.ciphertext);
  try {
    const plaintext = await crypto.subtle.decrypt(gcm(iv, itemAad(ids)), open.key, data);
    const { n, p } = JSON.parse(new TextDecoder().decode(plaintext));
    if (typeof n === "string" && typeof p === "string") return { name: n, password: p };
  } catch {
    // The reason is dropped on purpose: a parse error quotes the plaintext.
  }
  throw new UnlockError("Could not read this entry");
}
