# Vault watch links: implementation plan

Spec: `docs/superpowers/specs/2026-12-19-vault-watch-links-design.md` (approved). Read it first; this plan does not repeat its rules.
Branch: `feat/vault-watch-links`. Base: `main`.

## Who does what

Two people share one checkout (no worktrees), so work is split by **file ownership** and runs in order. Nobody edits a file another
owner has in the current task.

- **Orchestrator (Claude, tab t1):** the data contract (schema, migration, shared lib, server layer), the changelog, reviewing every
  worker diff, all commits, the full verification run, the PR.
- **Implementer (Codex worker, tab t4):** the app plumbing and UI on top of the contract: intake and actions, MCP, the Vault hook, the card
  and the edit sheet, CSS, and their tests.
- **Reviewer (Codex, tab t2):** reviews the spec, this plan, and each finished task's diff. Read-only.

Rules for the implementer:
- Do not commit, do not push, do not run `prisma migrate dev` or `prisma migrate deploy`, do not touch files outside your task.
- Each task ends with its gates green (stated per task) and a report file at `.claude/reports/task-N.md`: what changed, what you decided,
  anything you could not do. The orchestrator reviews the diff and commits.
- Tests that need a database use the local `fern_test` database through the existing test setup. Never point anything at another database.
- Write tests first for logic (red, then green). Keep the existing style: strict zod, small pure helpers in `src/lib/fern/vault.ts`,
  server code in `src/server`, no new dependencies.
- No attribution lines in anything you write. No new files outside the ones named, except tests next to the code they cover.
- Gates: `npx tsc --noEmit`, `npx eslint <your files>`, `npx vitest run <your test files>`.

## Task 1. The contract (orchestrator)

Files: `prisma/schema.prisma`, `prisma/migrations/20261219120000_vault_watch_links/migration.sql`, `src/lib/fern/vault.ts`,
`src/lib/fern/vault.test.ts`, `src/server/vault.ts`, `src/server/vault.test.ts`, existing tests that build a `VaultItemView`
(`src/lib/fern/vault.test.ts` and the factory in `src/components/fern/hooks/vault.test.ts`: add `watchLinks: []` now; Task 4 adds its behavioural tests).

1. Schema: `watchLinks Json @default("[]")` on `VaultItem`; hand-written SQL `ALTER TABLE "VaultItem" ADD COLUMN "watchLinks" JSONB NOT NULL DEFAULT '[]';`.
   Apply to the local `fern_test` database **only**. `prisma.config.ts` reads `DIRECT_URL` first, and the checked-in `.env` points that at a
   real database, so overriding `DATABASE_URL` alone is not safe. Procedure: export both `DATABASE_URL` and `DIRECT_URL` from `.env.test`
   (explicit values, which `dotenv` does not override), assert the database name in the effective URL is exactly `fern_test` and the host is
   `localhost` (abort otherwise), then run `npx prisma migrate deploy` so the history table records it. Then `prisma generate` and `prisma validate`.
   Any browser check that writes data uses the same `fern_test` database via the same two variables.
2. Lib: `WatchLink`, `VaultItemView.watchLinks`, `VAULT_LIMITS.watchLinks` (5) and `watchLabel` (40), `normalizeWatchUrl(raw): string | null`,
   `watchLinksSchema`, `parseStoredWatchLinks(json): WatchLink[]` (lenient, `[]` on garbage), `defaultWatchUrl`, `withDefaultLink`,
   `imdbTitleId(url)`, `watchButton(item)` (pure: returns `{ kind: "resume" | "watch" | "open"; label: string; href: string } | null`,
   using the default link, then `url`, then the TMDB page rule), `watchingFirst` ordering inside `sortVault`/`filterVault` for the
   "newest" and "oldest" sorts, and `undoPlan` carrying `watchLinks`. `restorePatch` unchanged.
3. Server: `itemSelect`/`toView`/`ItemRow`, `createSchema`, `patchSchema`, `CreateVaultInput`, `VaultPatch` with `watchLinks`, Prisma JSON typing,
   `setDefaultWatchLink(userId, id, url | null)` in one transaction.
4. Tests for all of it (see the spec's Testing section: lib and server parts). Fix every existing fixture the new field breaks.
5. Gate: `npx tsc --noEmit` clean, `npx vitest run src/lib/fern src/server/vault.test.ts` green. Commit.

## Task 2. Intake, TMDB and actions (implementer)

Files: `src/server/tmdb.ts`, `src/server/tmdb.test.ts`, `src/server/vault-intake.ts`, `src/server/vault-intake.test.ts`,
`src/app/actions/vault.ts`, `src/app/actions/vault.test.ts`.

1. `findByImdbId(imdbId, deps?)` in `tmdb.ts` exactly as in the spec ("IMDb paste"), with tests using a fake `fetch`.
2. `intakeLink(userId, url, deps, opts?)`, `intakeTitle(..., opts?)`, `intakeText(userId, title, kind, opts?)` with
   `opts = { watchLinks?: WatchLink[]; restore?: boolean }`, following the spec's step order for IMDb links. `watchLinks` is parsed with
   `watchLinksSchema` and passed to `createVaultItem` on every creating branch. A bad `watchLinks` returns the same `invalid` status the
   path already uses. Injectable deps: add `find` next to the existing ones.
3. Failure contract for bad `watchLinks` options: `intakeTitle` returns `{ status: "invalid" }` (extend its result union; `VaultAdd`'s `SaveOutcome`
   already handles `invalid`), validated **before** any duplicate restoration or outbound request. Malformed TMDB title input keeps today's
   `unavailable`. `intakeLink` and `intakeText` already return `invalid`.
3b. Actions: `saveVaultTitle(input, opts?)`, `saveVaultLink(url, opts?)`, `saveVaultText(title, kind?, opts?)`; `patchInput` accepts `watchLinks`
   (array of `{ label?: string | null, url: string }` with generous size caps; the server schema is the real check);
   new `setVaultWatchLink(id, url | null)` returning `{ ok: true; item } | { ok: false; rejected }` (ZodError is `invalid`, not found is `missing`).
4. Tests for every branch listed in the spec's Intake and Actions bullets, plus option propagation: `watchLinks` reach the created item for the
   title, link, text and IMDb-match paths, a duplicate keeps the existing links, and bad options return the contract above without any fetch.
5. Gate: tsc, eslint, `npx vitest run src/server/tmdb.test.ts src/server/vault-intake.test.ts src/app/actions/vault.test.ts`.

## Task 3. MCP (implementer)

Files: `src/mcp/write-tools.ts`, `src/mcp/write-tools.test.ts`, `src/mcp/read-tools.test.ts`, `src/app/api/mcp/route.test.ts`, `docs/mcp.md`.

1. `add_vault_item` accepts optional `watch_url` and passes `watchLinks: [{ label: null, url }]` to `createVaultItem`.
2. New `set_vault_watch_link { id, url | null }`, `destructive: true`, `area: "vault"`, calls `setDefaultWatchLink`, returns `{ id, title, watchLinks }`.
3. Update the exact tool-list assertion and add the tests from the spec's MCP bullet. `read-tools.test.ts` gets a real `list_vault` readback of
   `watchLinks`; `route.test.ts` checks `destructiveHint` and the Vault scope for `set_vault_watch_link`.
4. `docs/mcp.md`: document `watch_url`, `set_vault_watch_link` (null clears the default link and promotes the next one), and that `list_vault`
   returns `watchLinks`.
5. Gate: tsc, eslint, `npx vitest run src/mcp src/app/api/mcp`.

## Task 4. The Vault hook (implementer)

Files: `src/components/fern/hooks/vault.ts`, a new `src/components/fern/hooks/vault.test.ts` (extend if it exists), and
`src/lib/fern/vault.ts` **only** to add small pure helpers the hook needs (announce it in the report; the orchestrator is not editing that file during this task).

1. A module-level shared `PendingGroup` for the Vault query; `cancelQueries` before optimistic writes; refetch only when idle
   (spec: "Optimistic updates"). **Every** Vault write counts in the group until its cache reconciliation has finished: `editItem`,
   `setWatchLink`, `saveItem`, `setDone`, `deleteItem`, `restoreItem` (including its follow-up edit and done calls), and adds. For adds, the hook
   exposes `add` as today and a new `track<T>(write: () => Promise<T>): Promise<T>` helper that counts any promise in the group; `VaultAdd`
   (Task 5) wraps its save in `track`.
2. A per-item serial queue for `editItem`, the new `setWatchLink(id, url | null)`, `saveItem(id, patch)` (for the edit sheet), and `setDone`.
   Responses apply only when no later write for that item is queued; failures restore only their own fields if still unchanged.
3. `editItem` maps `watchLinks` optimistically. `setWatchLink` uses `withDefaultLink` for the optimistic value and calls `setVaultWatchLink`.
4. `restoreItem` passes `plan.watchLinks` through the intake action options; for a `link` plan it also passes `restore: true`. Remove nothing else.
5. Return `setWatchLink` and `saveItem` from the hook.
6. Tests: extract the reconciliation into pure functions so it can be tested without React, and cover the spec's "Optimistic reconciliation" list
   plus the focus-triggered refetch case (a stale fetch resolving after a write), a failure for one item while a create, a delete or a
   restore is pending (no refetch until idle), the failed-restore-then-retry case where links come back with the item, and a duplicate result
   that does not overwrite existing links. Update the `VaultItemView` fixture in `src/components/fern/hooks/vault.test.ts` for the new field.
7. Gate: tsc, eslint, `npx vitest run src/components/fern/hooks src/components/optimistic.test.ts src/lib/fern`.

## Task 5. Card, edit sheet, CSS (implementer)

Files: `src/components/fern/app/vault.tsx`, `src/components/fern/app/vault-edit.tsx`, `src/components/fern/app/vault-add.tsx` (only to wrap its
save in `track`; no UI change), `src/app/fern.css`, `src/app/fern-css.test.ts` (only if it checks rules you add), and
`src/lib/fern/vault.ts` + `src/lib/fern/vault.test.ts` **only** to add the pure edit-sheet helper below (ownership passes to you for this task).

1. Card footer uses `watchButton(item)`: anchor with `target="_blank"` and `rel="noopener noreferrer"`, label Resume, Watch or Open.
   The picked-for-you panel's "Open" link uses the same helper.
2. Inline link control (`WatchLinkField`, modelled on `AddLength`): "Add watch link" / "Change link", Enter saves, Escape cancels, invalid input
   shows an inline message and does not save, empty value on a prefilled field clears the default link. Saves through `setWatchLink`.
3. "Next episode": disabled while pending; after a **successful** episode save, if the item has a default link, open `WatchLinkField` prefilled
   with a "Skip" button. If the save fails, do not open it.
4. "N links" toggle (`<button aria-expanded>`) listing the other links as external anchors; labels render as text.
5. Edit sheet: the "Watch links" section with the opening snapshot comparison, rows (label, url, remove, make default, add another, max 5), inline
   errors; save through `useVault().saveItem`; the sheet no longer imports `editVaultItem`.
6. CSS: reuse `vault-len-in` and `vault-start` looks; phone layout must not overflow; respect `prefers-reduced-motion`.
7. Put the edit sheet's "did the link list change" decision in a pure helper (`watchLinksChanged(snapshot, draft)`, normalized comparison) with tests:
   links changed elsewhere while the sheet is open and only the title saved sends no `watchLinks`; an edited list is sent whole.
8. Gate: tsc, eslint, `npx vitest run src/lib/fern src/app/fern-css.test.ts`. Do not start the dev server; the orchestrator does the in-browser check.

## Task 6. Changelog, verification, PR (orchestrator)

1. Changelog entry at the top of `LOG` for December 19, 2026, plain language; nothing on the roadmap (`NEXT`) matches, so none is removed.
2. Full gates: `npx tsc --noEmit`, `npx eslint`, `npx vitest run` (whole suite against `fern_test`), `npm run build` if time allows.
3. In-browser check of the real flows if the app can be started with a test login; otherwise say so in the PR.
4. Reviewer code-review passes on the final diff until PASS.
5. Push the branch and open a PR (no attribution lines). Write the summary and the list of decisions for the owner.

## Order and handoffs

1 (me) -> reviewer sanity check of the contract diff -> 2 -> 3 -> 4 -> 5 (implementer, one after another; after each the reviewer
reads the diff, I fix or send findings back, then I commit). While the implementer works I write the changelog entry and prepare the PR text.

## Risks

- One shared checkout: a file touched by both sides. Mitigated by the ownership above; if the implementer needs a change in an orchestrator
  file, it writes the request in its report instead of editing.
- Optimistic reconciliation is the trickiest part (Task 4). Keep it in pure functions with tests.
- The migration only reaches production on deploy; it is additive (a new column with a default), so rolling back the app does not break it.
