# Passwords Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A `/passwords` page where a person saves passwords, encrypted in their browser, and copies them back.

**Architecture:** Pure Web Crypto code in `src/lib/fern/passwords/` produces ciphertext. `src/server/passwords.ts` stores it and enforces proof, revisions and caps without ever decrypting. A lockable in-memory session holds the only readable state.

**Tech Stack:** Next.js 16.5 (`cacheComponents`), React 19.3, Prisma 7, Zod 4, better-auth 1.7, Web Crypto, Vitest (node environment). No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-14-passwords-design.md`

## Global Constraints

- Read the relevant guide in `node_modules/next/dist/docs/` before writing Next code (`app/guides/preserving-ui-state.md` for Task 7).
- No plaintext name, password, master password or recovery key may reach the server, a log, React Query, or browser storage.
- PBKDF2-SHA256 600,000 iterations (accepted 600,000–2,000,000); AES-256-GCM, 12-byte IV, 128-bit tag; 16-byte salts.
- Master password: 12–128 characters, NFC, never trimmed. Name 1–100 characters, password 1–200 characters.
- 500 entries per account; item ciphertext at most 1,024 bytes; 5-minute idle lock.
- Every server function takes `userId` first; actions get it from `requireUser()` only.
- No MCP tool, scope or area for passwords.
- Tap targets at least 44px; light and dark; phone and desktop.
- **Database:** `.env` and `.env.test` point at `localhost:5432` (`fern`, `fern_test`). Confirm that before any migrate command. Never run a migration against another host.
- **Git:** work on the branch the owner names before Task 1. Do not create a branch or worktree, push, or open a PR unasked.

## Review Focus

1. Master password with accents typed in a different Unicode form, or with a trailing space: NFC forms unlock, the space is significant (Task 1).
2. Recovery key typed in lowercase, without hyphens, with `O` for `0` or `I` for `1`: accepted; one wrong character: "typo", not "wrong key" (Task 1).
3. An emoji-heavy name or password that is within the character limit but too big encoded: refused with a message before any request (Task 1).
4. The page locks while a save or decrypt is in flight: nothing reappears and nothing is copied (Task 5).
5. An entry added on the phone while the laptop is changing the password: the change is refused as stale and no entry is lost (Task 3).

## File Structure

| File | Responsibility |
|---|---|
| `src/lib/fern/passwords/types.ts` | Shared wire types and limits |
| `src/lib/fern/passwords/crypto.ts` | Encoding, key derivation, encryption, recovery key |
| `src/lib/fern/passwords/session.ts` | Unlocked keys, idle deadline, lock generation |
| `src/lib/fern/passwords/flows.ts` | Setup, unlock, save, rekey over an injected API |
| `src/server/passwords.ts` | Storage rules |
| `src/app/actions/passwords.ts` | Session and re-authentication wrappers |
| `src/components/fern/app/passwords/{view,gate,recovery-key,entry-sheet}.tsx` | Screen |
| `src/app/(app)/passwords/page.tsx` | Route |

---

### Task 1: Crypto core

**Files:**
- Create: `src/lib/fern/passwords/types.ts`, `src/lib/fern/passwords/crypto.ts`
- Test: `src/lib/fern/passwords/crypto.test.ts`

**Interfaces — Produces:**

```ts
// types.ts
export type Wrap = { iv: string; data: string };              // base64url
export type KeyRecord = { vaultId: string; formatVersion: 1; keyEpoch: number; iterations: number;
  masterSalt: string; recoverySalt: string; masterWrap: Wrap; recoveryWrap: Wrap };
export type NewKeys = KeyRecord & { proof: string };
export type VaultRecord = KeyRecord & { revision: number };
export type ItemRecord = { id: string; keyEpoch: number; revision: number; iv: string; ciphertext: string };
export type Entry = { name: string; password: string };
export type WriteResult = "ok" | "denied" | "stale" | "full" | "invalid" | "exists" | "missing";
export const LIMITS = { items: 500, name: 100, password: 200, masterMin: 12, masterMax: 128,
  plaintextBytes: 768, ciphertextBytes: 1024, iterations: 600_000, iterationsMax: 2_000_000, idleMs: 300_000 } as const;

// crypto.ts
export type OpenVault = { key: CryptoKey; proof: string };    // key is non-extractable
export function encodeFields(fields: string[]): Uint8Array;   // each: uint32 BE byte length, then UTF-8 bytes
export function masterPasswordProblem(password: string): "short" | "long" | "common" | null;
export function entryProblem(entry: Entry): "name" | "password" | "too-big" | null;
export function parseRecoveryKey(text: string): Uint8Array | null;  // null = bad length, character or checksum
export async function createKeys(args: { userId: string; vaultId: string; keyEpoch: number; masterPassword: string }):
  Promise<{ keys: NewKeys; open: OpenVault; recoveryKey: string }>;
export async function unlockWithPassword(userId: string, record: KeyRecord, password: string): Promise<OpenVault>;
export async function unlockWithRecovery(userId: string, record: KeyRecord, recoveryKey: string): Promise<OpenVault>;
export class UnlockError extends Error {}                     // wrong secret, damage or unsupported bounds
export async function sealEntry(open: OpenVault, ids: { userId: string; vaultId: string; keyEpoch: number; itemId: string },
  entry: Entry): Promise<{ iv: string; ciphertext: string }>;
export async function openEntry(open: OpenVault, ids: Parameters<typeof sealEntry>[1],
  sealed: { iv: string; ciphertext: string }): Promise<Entry>;
```

Format, which the signatures do not determine:
- Vault key: 32 random bytes. Import non-extractable for use; `fill(0)` the raw buffer after wrapping and deriving the proof.
- Wrap AAD: `encodeFields(["fern-pw","1","wrap",purpose,userId,vaultId,String(keyEpoch),String(iterations)])`, purpose `"master"` or `"recovery"`.
- Item AAD: `encodeFields(["fern-pw","1","item",userId,vaultId,String(keyEpoch),itemId])`.
- Master wrapping key: PBKDF2-SHA256 over UTF-8 of `password.normalize("NFC")`.
- Recovery wrapping key: HKDF-SHA256, ikm = 20 random bytes, salt = `recoverySalt`, info `"fern-passwords/v1/recovery"`.
- Proof: HKDF-SHA256, ikm = vault key, empty salt, info `"fern-passwords/v1/proof"`, 32 bytes, base64url.
- Recovery key text: Crockford base32 of the 20 bytes (32 chars) plus 4 chars from the first 20 bits of their SHA-256, as 9 groups of 4 joined by `-`. Parsing uppercases, strips spaces and hyphens, maps `O`→`0`, `I`/`L`→`1`.
- Entry plaintext: `JSON.stringify({ n, p })`, padded with spaces to a multiple of 256 bytes so length reveals little; over 768 bytes is `"too-big"`.
- Common passwords refused (case-insensitive): `password1234`, `123456789012`, `qwertyuiop12`, `passwordpassword`, `iloveyou1234`, `qwerty123456`, `password123!`, `letmein12345`, `welcome12345`, `adminadmin12`, plus any single repeated character.

- [ ] **Step 1: Write the failing tests** (cases, with `vaultId = "v1"`, `userId = "u1"`, password `"correct horse battery"`)

```ts
it("encodes fields with length prefixes", () =>
  expect([...encodeFields(["ab", ""])]).toEqual([0,0,0,2,97,98,0,0,0,0]));
it("unlocks with the password and with the recovery key to the same proof", async () => {
  const made = await createKeys({ userId: "u1", vaultId: "v1", keyEpoch: 1, masterPassword: PW });
  expect((await unlockWithPassword("u1", made.keys, PW)).proof).toBe(made.keys.proof);
  expect((await unlockWithRecovery("u1", made.keys, made.recoveryKey)).proof).toBe(made.keys.proof);
});
it("refuses a wrong password, another user, a changed epoch and swapped wraps"); // each rejects with UnlockError
it("treats NFC and NFD spellings as equal and a trailing space as different");
it("accepts a recovery key in lowercase without hyphens and with O/I lookalikes");
it("returns null for a recovery key with one character changed");
it("round-trips an entry and rejects it under another item id");
it("pads: passwords of 1 and 50 characters give equal ciphertext length");
it("reports too-big for 100 emoji as a name plus 200 emoji as a password");
it("refuses iterations outside 600000..2000000 before deriving");
it("flags 'aaaaaaaaaaaa' and 'Password1234' as common, 11 characters as short");
```

Add one fixed-vector test: the exact base64url proof for a vault key of 32 bytes `0x01`, computed once independently with `node:crypto` `hkdfSync` and pasted in as a literal.

- [ ] **Step 2:** `npx vitest run src/lib/fern/passwords/crypto.test.ts` — expected FAIL (module missing).
- [ ] **Step 3:** Implement `types.ts` and `crypto.ts` using only `globalThis.crypto`.
- [ ] **Step 4:** Same command — expected PASS.
- [ ] **Step 5:** `git add src/lib/fern/passwords && git commit -m "feat(passwords): browser-side encryption format"`

---

### Task 2: Tables

**Files:**
- Modify: `prisma/schema.prisma` (two models, `User` back relations), `prisma/checks.sql`
- Create: `prisma/migrations/<timestamp>_passwords/migration.sql`
- Test: `src/server/constraints.test.ts`

**Interfaces — Produces:**
- `PasswordVault`: `userId String @id`, `vaultId String`, `formatVersion Int`, `keyEpoch Int`, `revision Int`, `iterations Int`, `masterSalt`, `recoverySalt`, `masterIv`, `masterData`, `recoveryIv`, `recoveryData`, `proofHash String`, `lastRekeyId String?`, `resetGrantHash String?`, `resetGrantRevision Int?`, `resetGrantExpiresAt DateTime?`, `createdAt`, `updatedAt`.
- `PasswordItem`: `id String @id` (client UUID), `userId`, `keyEpoch Int`, `revision Int`, `iv String`, `ciphertext String`, `createdAt`, `updatedAt`, `@@index([userId])`.
- Both `onDelete: Cascade` from `User`; timestamps `@db.Timestamptz(3)`.
- CHECK `PasswordItem_ciphertext_length_check`: `char_length("ciphertext") <= 1400`.

- [ ] **Step 1: Failing tests** in `constraints.test.ts`: `"deleting a user removes their password vault and items"` (create both, `testDb.user.delete`, both counts are 0) and `"rejects an oversized password ciphertext"` (1,401 characters rejects with `/constraint/i`).
- [ ] **Step 2:** `npx vitest run src/server/constraints.test.ts` — FAIL.
- [ ] **Step 3:** Add models. Check the database host, then `npm run db:migrate -- --create-only --name passwords`, append the CHECK to the SQL and to `checks.sql`, `npx prisma migrate dev`, then `DATABASE_URL="$(grep '^DATABASE_URL=' .env.test | cut -d= -f2- | tr -d '"')" npx prisma migrate deploy` (first confirm `DIRECT_URL` and the other overrides in `prisma.config.ts` are unset, or they win).
- [ ] **Step 4:** Tests PASS.
- [ ] **Step 5:** Commit `feat(passwords): tables`.

---

### Task 3: Storage rules

**Files:**
- Create: `src/server/passwords.ts`
- Test: `src/server/passwords.test.ts`

**Interfaces — Consumes:** Task 1 types, Task 2 models. **Produces:**

```ts
export async function getPasswordVault(userId: string): Promise<{ vault: VaultRecord; items: ItemRecord[] } | null>;
export async function createPasswordVault(userId: string, keys: NewKeys): Promise<WriteResult>;
export async function createPasswordItem(userId: string, input: { proof: string; id: string; keyEpoch: number; iv: string; ciphertext: string }): Promise<WriteResult>;
export async function updatePasswordItem(userId: string, input: { proof: string; id: string; keyEpoch: number; revision: number; iv: string; ciphertext: string }): Promise<WriteResult>;
export async function deletePasswordItem(userId: string, input: { proof: string; id: string; keyEpoch: number; revision: number }): Promise<WriteResult>;
export async function rekeyPasswordVault(userId: string, input: { proof: string; requestId: string; vaultRevision: number;
  next: NewKeys; items: { id: string; revision: number; iv: string; ciphertext: string }[] }): Promise<WriteResult>;
export async function issueResetGrant(userId: string): Promise<string | null>;   // null = no vault
export async function resetPasswordVault(userId: string, input: { grant: string; vaultId: string }): Promise<WriteResult>;
```

Rules:
- Strict Zod schemas; a failure returns `"invalid"`. Every write runs in one transaction after `SELECT "id" FROM "user" WHERE "id" = $1 FOR UPDATE` (as `lockUser` in `src/server/vault.ts`).
- `proofHash` = SHA-256 hex of the proof; compare with `timingSafeEqual`. Never log input.
- Retries: `createPasswordVault` with the existing `vaultId` and `proof` → `"ok"`, otherwise `"exists"`. `createPasswordItem` with an existing own id and identical ciphertext → `"ok"`. `rekey` whose `requestId` equals `lastRekeyId` → `"ok"` without changes. `reset` when no vault has that `vaultId` for the user → `"ok"`.
- `rekey`: `next.vaultId` unchanged, `next.keyEpoch === keyEpoch + 1`, and the submitted `{id, revision}` set equals the stored set, else `"stale"`. It replaces keys, `proofHash`, every item, bumps `revision`, sets `lastRekeyId` and clears the grant.
- Grant: 32 random bytes, base64url; store its hash, the current vault `revision`, expiry `now + 5 min`. Reset requires hash, expiry, revision and `vaultId` to match, then deletes items and vault together.

- [ ] **Step 1: Failing tests** (mock `@/lib/db` with `testDb` as `vault.test.ts` does; build fixtures with `createKeys` and `sealEntry`)

```ts
it("stores and returns a vault, and returns null to another user");
it("creates, updates and deletes an item with the right proof");
it("denies every write with a wrong proof and changes nothing");
it("another user with their own valid proof cannot touch my item");        // "missing"
it("refuses a stale revision and a stale key epoch");
it("refuses the 501st item, including two concurrent creates at 499");
it("treats repeated setup, create, rekey and reset as already done");
it("rekey is refused as stale when an item was added after it was prepared, and keeps all items"); // Review Focus 5
it("rekey is all or nothing when one item payload is invalid");
it("after rekey the old proof is denied");
it("reset needs a live grant: wrong, expired, reused and pre-change grants are denied");
it("a replayed old reset cannot delete a newly created vault");
it("never stores a plaintext name, password or master password");           // JSON of all rows
```

- [ ] **Step 2:** `npx vitest run src/server/passwords.test.ts` — FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(passwords): storage with proof, revisions and reset grant`.

---

### Task 4: Actions and re-authentication

**Files:**
- Create: `src/app/actions/passwords.ts`
- Modify: `src/server/vault-quota.ts` (add bucket `pwreset: { limit: 5, windowSec: 900 }`)
- Test: `src/app/actions/passwords.test.ts`

**Interfaces — Produces** (`"use server"`, each calls `requireUser()` first):

```ts
export async function fetchPasswordVault(): ReturnType<typeof getPasswordVault>;
export async function setupPasswords(keys: NewKeys): Promise<WriteResult>;
export async function addPassword(input), editPassword(input), removePassword(input), rekeyPasswords(input): Promise<WriteResult>;
export async function requestPasswordReset(fernPassword?: string): Promise<{ ok: true; grant: string } | { ok: false; reason: "reauth" | "limited" | "missing" }>;
export async function resetPasswords(input: { grant: string; vaultId: string }): Promise<WriteResult>;
```

`requestPasswordReset`: take the `pwreset` quota; then either `auth.api.verifyPassword({ body: { password }, headers: await headers() })` succeeds, or the current session's `createdAt` (from `auth.api.getSession`) is under 5 minutes old, meaning a real sign-in just happened. `updatedAt` never counts. Otherwise `"reauth"`. Server actions already reject cross-origin posts; do not add `allowedOrigins`.

- [ ] **Step 1: Failing tests** (mock `requireUser`, `next/headers` and `@/lib/auth`)

```ts
it("every action redirects when signed out and writes nothing");
it("grants a reset after the right Fern password");
it("refuses a wrong password on an old session");
it("grants a reset for a session created 1 minute ago with no password");
it("refuses a 1-hour-old session that was just refreshed");
it("limits the sixth attempt in 15 minutes");
```

- [ ] **Step 2–4:** run `npx vitest run src/app/actions/passwords.test.ts` (FAIL), implement, run (PASS).
- [ ] **Step 5:** Commit `feat(passwords): actions and reset re-authentication`.

---

### Task 5: Unlocked session and client flows

**Files:**
- Create: `src/lib/fern/passwords/session.ts`, `flows.ts`
- Test: `session.test.ts`, `flows.test.ts` beside them

**Interfaces — Produces:**

```ts
export type Unlocked = OpenVault & { userId: string; vault: VaultRecord };
export function createUnlockSession(opts: { idleMs: number; now: () => number; onLock: () => void }): {
  unlock(u: Unlocked): void; current(): Unlocked | null;  // past the deadline: locks and returns null
  touch(): void; lock(): void; generation(): number;      // lock() increments
};
export type PasswordsApi = { load: typeof fetchPasswordVault; setup: typeof setupPasswords; add: typeof addPassword;
  edit: typeof editPassword; remove: typeof removePassword; rekey: typeof rekeyPasswords };
export type Row = Entry & { id: string; revision: number };
export async function prepareSetup(userId: string, masterPassword: string): Promise<{ recoveryKey: string; confirm(typed: string): Promise<WriteResult | "mismatch"> }>;
export async function openRows(u: Unlocked, items: ItemRecord[]): Promise<{ rows: Row[]; unreadable: number }>;  // sorted by name
export async function saveEntry(api: PasswordsApi, u: Unlocked, entry: Entry, existing?: Row): Promise<WriteResult>;
export async function prepareRekey(api: PasswordsApi, u: Unlocked, newMasterPassword: string): Promise<{ recoveryKey: string; confirm(typed: string): Promise<WriteResult | "mismatch"> }>;
```

`confirm` sends nothing unless the whole typed key decrypts the new recovery wrap. `prepareRekey` refuses (`"stale"`) if any item is unreadable, so nothing is silently dropped. It keeps one `requestId` across retries.

- [ ] **Step 1: Failing tests**

```ts
it("locks once the clock passes the idle deadline, even if no timer fired");
it("touch extends the deadline; lock bumps the generation and calls onLock once");
it("work started before a lock can tell it must be discarded");            // Review Focus 4
it("setup sends nothing until the full recovery key is typed back");
it("rekey keeps every entry and retires the old password and recovery key"); // real server functions on testDb
it("a failed request leaves the old password working, and retrying succeeds");
it("an unreadable item is counted, and blocks rekey");
it("no API call contains a name, password or secret");
```

- [ ] **Step 2–4:** `npx vitest run src/lib/fern/passwords` (FAIL), implement, run (PASS).
- [ ] **Step 5:** Commit `feat(passwords): lockable session and flows`.

---

### Task 6: Logos

**Files:**
- Modify: `src/lib/fern/brand-data.ts`, `src/components/fern/app/money-dialog.tsx`
- Test: `src/lib/fern/brands.test.ts`

Add entries with `group: "Accounts"` for Gmail, Google, Facebook, Messenger, Instagram, TikTok, Discord, PayPal and `X (Twitter)` (alias `twitter`, not `x`). Paths come from simple-icons (`https://cdn.simpleicons.org/<slug>`); one not available there gets `path: null` and a letter `mark`. The subscription picker filters `group !== "Accounts"`.

- [ ] **Step 1: Failing tests:** `brandMark("Gmail work").path` matches `/^[Mm]/`; `findBrand("Facebook")?.name` is `"Facebook"`; `findBrand("Google Workspace")?.name` stays `"Google Workspace"`; `brandMark("BDO savings").known` is `false`.
- [ ] **Step 2–4:** `npx vitest run src/lib/fern/brands.test.ts` (FAIL), add, run (PASS).
- [ ] **Step 5:** Commit `feat(passwords): logos for common accounts`.

---

### Task 7: The page

**Files:**
- Create: `src/app/(app)/passwords/page.tsx`, the four components under `src/components/fern/app/passwords/`
- Modify: `src/app/fern.css`, `src/components/query-keys.ts`

**Interfaces — Consumes:** Task 5 and `BrandMark`. **Produces:** `PasswordsView()`, and `announceLock(): void` in `session.ts` (posts `"lock"` on `BroadcastChannel("fern-passwords")`), called by `signOutAndClear`.

Visual reference: https://claude.ai/artifact/6bKTuntCwz8RhnJjju3ARg.

Screens and exact copy:
- Setup: "Only you can read these." / "Choose a master password. A short phrase you will remember works well."
- Recovery key: Copy, Print, a field for the **whole** key (the mockup's "last 4" is superseded), and "Lose both the password and this key and your saved passwords are gone. Fern cannot restore them."
- Unlock failure: "Could not unlock: check your password, or use your recovery key".
- List: search, logo, name, Copy password; sheet with show/hide, edit, delete with confirmation; quick-pick logos when adding.
- Menu: Change master password; "Delete everything and start over" (asks the Fern password, or says to sign out and sign in again with Google, then a typed `DELETE`).
- `"stale"` reloads and says "Changed somewhere else. Reloaded."; a load failure shows an error with Retry, never an empty list or the setup screen.

Locking: one `lock()` that resets the session, rows, search text, every field, open sheet and recovery screen. Call it from the Lock button, a 1-second deadline check, a `useLayoutEffect` cleanup (Activity hide), `pagehide`, `pageshow` with `persisted`, a `"lock"` broadcast and any action failure from a lost session. Check `current()` before every reveal and copy, and compare `generation()` after every `await`. No `useQuery` for this data.

- [ ] **Step 1:** Build the route and components.
- [ ] **Step 2:** `npx tsc --noEmit && npm run lint` — expected: no errors.
- [ ] **Step 3:** `npm run build && npm start`, then in a browser at 390px and 1280px, light and dark: set up, add Netflix and Gmail, copy and paste, lock, navigate to Today and back (must be locked), use back/forward (locked), sign out in a second tab (first tab locks), recover with the key, change the password.
- [ ] **Step 4:** Commit `feat(passwords): page`.

---

### Task 8: Navigation, headers, privacy and the no-AI guarantee

**Files:**
- Modify: `src/lib/fern/data.ts` (`NAVMETA`, `SIDEBAR_NAV`: `["passwords", "Passwords", "lock"]` after vault; add a `lock` icon in `src/components/fern/icon.tsx` if absent), `src/lib/fern/sidebar.ts` (Plan group), `src/components/fern/app/nav-data.ts` (count `""`), `src/proxy.ts` (`"/passwords/:path*"`), `public/sw.js` (`APP_PAGES`, so a bedtime tap still records there), `next.config.ts`, `src/components/fern/landing/legal.tsx`
- Test: `src/proxy.test.ts`, `src/mcp/read-tools.test.ts`, the existing sidebar tests

`next.config.ts`: for `/passwords`, the same `frame-ancestors 'none'` and `X-Frame-Options: DENY` headers as `/oauth/:path*`. Privacy text, under a "Passwords" heading: "The names and passwords you save in Passwords are encrypted in your browser with your master password before they reach Fern. Fern cannot read them or reset your master password. If you lose both your master password and your recovery key, they cannot be recovered."

Check that the command palette, mobile nav and onboarding preview pick the entry up from these lists; follow any type error for per-page records (for example `src/lib/fern/intros.ts`).

- [ ] **Step 1: Failing tests:** proxy redirects a signed-out `/passwords` to `/auth?next=%2Fpasswords`; no MCP tool name matches `/passw/i` and `"passwords"` is not an MCP area.
- [ ] **Step 2–4:** `npm test` (new cases FAIL), implement, `npm test && npx tsc --noEmit && npm run lint && npm run build` all pass.
- [ ] **Step 5:** Commit `feat(passwords): navigation, headers and privacy note`.

---

## After the last task

- Whole-branch security review against the spec.
- The owner tries it with a low-value account first. Production applies the migration on the next production deploy (`vercel-build`); previews need their own database.
