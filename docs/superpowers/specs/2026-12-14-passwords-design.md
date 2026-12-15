# Passwords: a private place to save passwords and copy them back

Date: 2026-12-14. Status: draft for approval, revised after a Codex review.

## Intent and why

The owner keeps forgetting passwords (Facebook, bank, email) and relies on passkeys. Without the passkey device there is no way in. They want a place in Fern they can trust to save passwords and copy them back later. They do not want autofill.

The media Vault (movies, articles) is unrelated. This feature is called **Passwords**, at `/passwords`, with its own tables.

## Goals

- Add, search, copy, edit and delete passwords. Each entry is a name ("Netflix", "Gmail work") and a password. No username, email, website or note.
- Show the service's logo, matched from the name.
- Fern's server and database never receive names, passwords, the master password or the recovery key in readable form.
- One master password unlocks. A recovery key covers forgetting it.
- Works on phone and desktop, light and dark, tap targets at least 44px.

## Non-goals (v1)

Autofill, browser extension, passkey unlock, password generator, 2FA codes, import or export, sharing, attachments, offline use, a separate domain for this page, and the "lockout plan" idea.

## Anti-goals

- No AI or MCP access: no tool and no token scope reaches this data.
- No "reset my master password" by email or by support.
- A forgotten password plus a lost recovery key must never look recoverable.
- A failure must never look like an empty list or trigger a reset.

## Approaches considered

| Approach | Trade-off |
|---|---|
| A. Server encrypts with its own key | Nothing to remember, but the server can read everything |
| **B. Master password, plus a recovery key (chosen)** | The server cannot read it. One password to remember, one code to keep safe |
| C. Passkey unlock plus a recovery key | Nothing to remember, but depends on browser and device support |

The owner chose B with a recovery key. C was recommended and declined.

## Design

### Keys (in the browser, Web Crypto, no new dependency)

- A random 256-bit **vault key** encrypts each entry with AES-256-GCM.
- The vault key is stored twice, each copy also AES-256-GCM encrypted:
  - by a key from the master password (PBKDF2-SHA256, 600,000 iterations);
  - by a key from the recovery key (HKDF-SHA256 with its own purpose label).
- Every encryption uses a fresh random 12-byte IV and a 128-bit tag. Salts are 16 random bytes.
- Additional data binds each ciphertext to what it is: user id, vault id, key epoch, format version, and either the item id or the wrap purpose. The encoding is length-prefixed so fields cannot run together. The plan writes this out byte by byte and tests it with fixed known answers.
- **Recovery key:** 160 random bits, shown as grouped characters with no look-alikes, plus a checksum so a typo is reported. Copy and print buttons. It is saved to the server only after the person types or pastes the **whole** key back and it decrypts the wrapped copy.
- **Master password:** at least 12 characters, entered twice, not trimmed, Unicode normalised (NFC). Common passwords are refused in the browser. The setup screen suggests a short phrase.
- Format version and iteration count are stored and checked against allowed bounds before use.

### Data

- `PasswordVault` (one per user): `userId`, `vaultId`, `formatVersion`, `keyEpoch`, `revision`, `iterations`, two salts, two wrapped keys with IVs, `proofHash`, timestamps.
- `PasswordItem`: `id`, `userId`, `keyEpoch`, `revision`, `iv`, `ciphertext`, timestamps.
- At most 500 items, 1 KB ciphertext each, enforced on the server inside the transaction.
- Both relations cascade with the user. Fern has no account-deletion screen today (deletion is by email request), so a database test proves the cascade.

### Server rules

- Every read and write gets the user from `requireUser()`. MCP tokens never count as a session.
- **Every write, deletes included, requires the proof** (the two exceptions follow): a second value derived from the vault key with its own HKDF label, stored only as a hash and never logged. A stolen Fern session can then download ciphertext but cannot change or delete it without one of the exceptions.
  - Setup needs no proof and works only when no vault exists.
  - Lost-both reset needs a **reset grant** instead (below).
  - Changing the password or recovering is authorised by the old proof, and installs the new one in the same transaction.
- The plan defines how retries of rotation and reset are recognised, so a repeated request can never reset a newer vault. Writes are accepted only from Fern's own origin.
- Every write states the revision and key epoch it was based on. A stale one is refused and the screen reloads, so two tabs or devices cannot silently overwrite each other.

### Flows

- **First visit:** explain, set the master password, save and confirm the recovery key, then create the vault in one write.
- **Unlock:** master password. Failure says "Could not unlock: check your password, or use your recovery key".
- **Change master password or recover:** one operation. The browser makes a new vault key and recovery key, re-encrypts every entry, asks the person to confirm the new recovery key, then replaces everything in a single transaction. Until it commits, the old secrets keep working; after it, they do not. Retrying after a lost response is safe.
- **Lost both:** "Delete everything and start over". No proof is possible here. The person proves who they are again (Fern password, or a new Google sign-in) and the server, having checked that itself, issues a single-use grant that lasts 5 minutes and is tied to that user, vault and revision. It is used up in the same transaction that deletes. They also type a confirmation. A session refresh, cookie or browser timestamp never counts.

### Locking

- **Lock** button, 5 idle minutes, leaving the page, sign-out, session failure, and lock or sign-out in another tab.
- One lock routine drops the keys and all readable state (rows, search text, form fields, open rows and forms, recovery screen) and cancels in-flight work so nothing reappears or gets copied afterwards.
- Next.js keeps hidden pages mounted when `cacheComponents` is on, so this runs in layout-effect cleanup and on `pagehide`/`pageshow`. Read `node_modules/next/dist/docs/` first.
- The idle time is checked against the clock before every reveal and copy, since background timers are slowed.
- Switching browser tabs does not lock. Nothing readable goes into React Query caches or browser storage.

### Screen

- List sorted by name, with search. Each row: logo, name, **Copy password**.
- No modals on this page: adding opens a form above the list, and tapping a row opens it in place to show or hide the password, edit or delete (with a confirmation, no undo).
- **Logos** reuse `BrandMark`, drawn from icons shipped with Fern (full-colour files in `public/brands/` for common accounts), so nothing is fetched from outside. Check existing names and aliases, then add the common services missing (Gmail, YouTube, Facebook, Instagram, Google and so on). Unknown names get a coloured initial. Adding shows quick-pick logos.
- Sidebar, mobile nav and command palette entries. `/passwords` added to the proxy matcher.
- `/passwords` cannot be framed, and runs no third-party script or analytics.
- The privacy page says what is stored, and that entries are unrecoverable if **both** the master password and the recovery key are lost.

## Known limits (the owner accepts these by approving)

- Malicious code running in Fern's pages (compromised deployment, dependency or script injection) can read everything while you unlock or are unlocked. A strict content security policy is not part of v1.
- Anything that can see your screen or control your browser, an AI agent included, can see an unlocked page.
- Someone holding the database can guess master passwords offline.
- An old copy of the database plus an old secret still opens what that copy held. If a secret leaks, change the actual account passwords too.
- Copied passwords stay on the clipboard, and browser memory cannot be reliably wiped.
- **The recovery key does not get you into Fern.** If signing in to Fern depends on an email or Google password that is only saved inside Fern, a lost device still locks you out. Keep an independent way in (that password written down with the recovery key, or a second sign-in method).
- Someone with a stolen session who can also pass re-authentication can delete everything.
- **There is no backup of your own.** If Fern's database is lost, so are the entries.
- No outside security review.

## Tests

- Fixed known answers for the crypto format; wrong secret, tampered, swapped and wrong-epoch ciphertext fail.
- Recover and change password keep every entry; a failure at any step leaves the old secrets working; two tabs racing cannot corrupt the vault.
- Every server function: no session, expired session, another user's ids, an MCP token, missing or wrong proof, caps and sizes.
- Requests contain no readable names, passwords or secrets. MCP tool list unchanged.
- Production build in the browser, phone and desktop width: setup, add, copy, every lock trigger, back and forward, sign in as another user, recover.

## Calls I made, please check

- Name "Passwords", separate from the Vault.
- 12-character minimum, 5-minute idle lock, 500 entries.
- PBKDF2 instead of Argon2id, which would need a new library.
- No password generator, export or separate domain in v1.
