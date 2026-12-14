/** AES-256-GCM output, both base64url. */
export type Wrap = { iv: string; data: string };

export type KeyRecord = {
  vaultId: string;
  formatVersion: 1;
  keyEpoch: number;
  iterations: number;
  masterSalt: string;
  recoverySalt: string;
  masterWrap: Wrap;
  recoveryWrap: Wrap;
};

export type NewKeys = KeyRecord & { proof: string };
export type VaultRecord = KeyRecord & { revision: number };
export type ItemRecord = { id: string; keyEpoch: number; revision: number; iv: string; ciphertext: string };
export type Entry = { name: string; password: string };
/** What a load returns. `userId` is the signed-in account on the server, which a stale tab's screen may not match. */
export type LoadedVault = { userId: string; vault: VaultRecord | null; items: ItemRecord[] };
export type WriteResult = "ok" | "denied" | "stale" | "full" | "invalid" | "exists" | "missing";

/** `name`, `password` and `master*` count Unicode code points. */
export const LIMITS = {
  items: 500,
  name: 100,
  password: 200,
  masterMin: 12,
  masterMax: 128,
  plaintextBytes: 768,
  ciphertextBytes: 1024,
  iterations: 600_000,
  iterationsMax: 2_000_000,
  idleMs: 300_000,
} as const;
