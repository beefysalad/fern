# Fern Desktop App Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Here "subagent" means the dedicated Codex worker in Kaze tab **t8 (named WORKER CODEX)** for tasks marked **Owner: Codex**; Claude implements the tasks marked **Owner: Claude**. Kaze tab **t7** is the separate read-only reviewer (it reviewed the spec and this plan); cross-reviews of Claude's commits and the final whole-branch review go to t7, never to t8. The owner has already given t8 standing approval for tasks Claude delegates under this plan.

**Goal:** Ship a downloadable, unsigned Tauri 2 desktop app for Fern on macOS and Windows, with Google sign-in and Calendar connect handed off through the system browser.

**Architecture:** A Rust shell (`src-tauri/`) loads the hosted site, enforces a navigation policy, intercepts three same-origin sentinel paths guarded by a per-document token, and redeems a PKCE-style one-time code for its own independent better-auth session. The web app gains a small `/desktop/*` surface, a better-auth plugin endpoint for the exchange, two new tables, a `/download` page, and a release workflow.

**Tech Stack:** Tauri 2 (Rust), Next.js 16, better-auth 1.7.30, Prisma 7 / Postgres, Vitest (Node only, no DOM renderer), GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-12-19-desktop-app-design.md` (revision 7, Codex PASS). Executors read it alongside this plan.

## Execution protocol (read first)

- **Branch first.** Task 0 creates `feat/desktop-app` from `origin/main` before any other change. `fix/calendar-sync-and-audit` is not used. No other branch or worktree. No push, PR or tag without the owner's say-so.
- **Phases.** Tasks in one phase run at the same time; each phase pairs two tasks with disjoint files and different kinds of work. Only the DB-owner of a phase touches `fern_test`.

  | Phase | Claude | Codex | Peer limits |
  |---|---|---|---|
  | A | T1 Prisma + local DBs | T2 Rust scaffold + cookie spike (Node fixture, no Next, no DB) | none shared |
  | B | T4 Rust | T3 DB tests | Claude: cargo only |
  | C | T5 DB tests | T6 Rust | Codex: cargo only |
  | D | T8 Rust | T7 DB tests | Claude: cargo only |
  | E | T9 web, unit tests | T10 Rust (edits only `src-tauri/`) | repo-wide `tsc`/`lint` allowed (peer edits no TS) |
  | F | T13 web, unit tests; then reviews T11 | T11 web, DB tests; then reviews T13 | **no repo-wide `tsc`/`lint`**; each runs `npx eslint <own paths>` only; only Codex runs DB tests |
  | G | — | T12 CI + icons | none |
  | H | T14 | read-only review | none |

- **Dispatch.** Claude sends Codex implementation tasks with `"$KAZE_BIN" send t8 "<brief>"`: the plan path, the task number, "read Global Constraints, your task and the spec sections it cites; touch only the files your task lists; commit as the protocol says; reply `DONE <sha>` or `BLOCKED <reason>`". Then `"$KAZE_BIN" wait t8 --timeout 600` in the background; if it times out, read t8's screen and keep waiting; a phase ends only when both tasks and both cross-reviews (and any fixes) are done.
- **Commits.** Same checkout, so never plain `git commit`. Task 0 creates `.git/fern-commit.sh` (inside `.git`, so untracked), used by both agents:
  ```sh
  #!/bin/sh
  # usage: .git/fern-commit.sh "<message>" <path>...   prints the new SHA on success, exits non-zero otherwise
  msg=$1; shift
  until mkdir .git/fern-commit.lock 2>/dev/null; do sleep 1; done
  trap 'rmdir .git/fern-commit.lock' EXIT
  before=$(git rev-parse HEAD) || exit 1
  git add -- "$@" && git commit -q -m "$msg" -- "$@" || exit 1
  after=$(git rev-parse HEAD) || exit 1
  [ "$before" != "$after" ] || exit 1
  echo "$after"
  ```
  An exit status other than 0 means the task is `BLOCKED`, never `DONE`. Report only the printed SHA (never "HEAD"). Then `git show --stat --name-only <sha>` must list only the task's paths, and `git log -1 --format=%B <sha> | grep -iE "co-authored-by|generated with"` must print nothing (no attribution lines in this repo's history). Message style `type(scope): lowercase summary`. Reviews use the reported SHA.
- **Rust environment.** Every Rust command is run as `. "$HOME/.cargo/env" && cargo ... --manifest-path src-tauri/Cargo.toml` (the whole suite, never a positional filter, so `cargo test --manifest-path src-tauri/Cargo.toml`). Every Rust task may edit `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock` and add its `pub(crate) mod x;` line in `src-tauri/src/lib.rs`.
- **Cross-review.** After a task's commit, the other side reviews it read-only against the task text and replies `APPROVE` or `CHANGES: <list>`; the owner fixes before the next phase. Claude reads t8's diffs itself; t7 reviews Claude's commits (`"$KAZE_BIN" send t7`).
- **Test harness limits.** Vitest runs in Node with no DOM renderer. UI logic is extracted into pure functions under `src/lib/fern/` and tested there; things only a real window can show are checked in Task 14. DB-backed tests import `@/test/db` directly (so the unit config excludes them), mock `@/lib/db` to `testDb`, and inject a Google provider the way `src/lib/auth.test.ts` does (`.env.test` has no Google config). Pages that read the session or query follow `src/app/auth/page.tsx` (runtime reads under `Suspense`, because of `cacheComponents`).
- **Database authority.** The owner gave Claude full authority to run Prisma migrations for this work without asking again. Task 1 uses it on the local dev and test databases only. Production is migrated by `vercel-build` (`prisma migrate deploy`) when the branch merges; the migration is additive.
- **Gate.** Task 2's cookie spike is go/no-go. If it fails, stop, record why, tell the owner.

## Global Constraints

- Product name `Fern`; bundle identifier `site.fernlife.desktop`; desktop version `0.1.0`, independent of `package.json`.
- Configured origin: `https://fernlife.site` (release builds); `http://localhost:3000` (debug builds). One constant per profile in `src-tauri/src/consts.rs`. Windows are created in Rust code; `tauri.conf.json` declares none, `frontendDist` points at an empty stub folder, `beforeDevCommand` and `beforeBuildCommand` are empty (so desktop CI never builds the Next app), and the Fern site is always loaded as an external URL.
- Shared names in `consts.rs` (Rust) and `src/lib/fern/desktop.ts` (TS): JS global `window.fernDesktop`, ready event `fern-desktop-ready`, sentinel token query key `t`, exchange path `/api/auth/desktop/exchange`, health path `/api/health`, failure marker `/auth?desktop=failed`.
- No Tauri capabilities or IPC for the remote origin; `withGlobalTauri` off; the generated default capability is removed and remote denial is tested. The bundled offline page is served from a custom protocol `fern-offline` (not from the dev server or `frontendDist`) in its **own window labeled `offline`**; the Fern site loads in the window labeled `main`. Only the `offline` window label is granted the `retry_launch` command (a capability file listing `"windows": ["offline"]` and no `remote` section), declared in the app manifest (`build.rs`); the command also checks that its caller's label is `offline` and its URL satisfies `launch::is_offline_page`. The `main` window has no capability at all. Tauri maps a custom scheme to `http://fern-offline.localhost/` on Windows, so the offline URL and its check are platform-specific helpers (`launch::offline_url()`, `launch::is_offline_page(&Url)`: exact scheme, host, no port, path `/`, no query or fragment), never a literal compare.
- Allowed navigations: configured origin, `https://challenges.cloudflare.com`, and (only in the `offline` window) the page for which `launch::is_offline_page` is true. Everything else is cancelled, never sent to the browser from the navigation hook. Popups denied. External links reach the browser only through `/desktop/open`. Windows also gets frame-navigation handling (Task 10).
- Cross-module items are `pub(crate)`, including every struct field another module reads. All WebView2 cookie reads and writes (including the flow-start snapshot) run on worker threads or async tasks, never inside a synchronous event handler.
- Sentinel paths: `/desktop/start-google`, `/desktop/connect-calendar`, `/desktop/open`; each URL carries `t=<token>` built by `desktopUrl`. Token is fresh per top-level document load, set only by a guarded main-frame script after load, invalidated on document replacement and not on cancelled sentinel loads.
- Code life 60 s; flow life 5 min; calendar intent life 10 min. Challenge `S256(verifier)` base64url no padding; verifier and code are 32 random bytes; codes and intents stored as SHA-256 hashes, single use.
- Deep link `fern://auth?code=<code>&state=<state>`: scheme `fern`, host `auth`, no path, exactly those two parameters.
- Cookie names accepted: `better-auth.session_token`, `__Secure-better-auth.session_token`. Reject any `Set-Cookie` with `Domain` or another name. Host-only, path `/`.
- Exchange endpoint: `POST /api/auth/desktop/exchange` (better-auth plugin; see Deviations); success `200 {"ok":true}` plus the session cookie, failures one generic `400 {"error":"invalid"}`, always `Cache-Control: no-store`; nothing secret is logged.
- Signing: macOS ad-hoc (`signingIdentity: "-"`) universal `.dmg`; Windows x64 NSIS `.exe` unsigned. No auto-updater.
- Releases: tag `desktop-v<version>`; one publish job after both builds; draft then publish with `make_latest=false`; installers plus `SHA256SUMS`; never edited after publishing; no rolling release; `release.yml` (`v*`) untouched.
- Download lookup: highest stable desktop SemVer across all pages of GitHub releases (not the first eligible page), among published, non-draft, non-prerelease `desktop-v*` releases that have a `.dmg` (or `.app.zip`), a `-setup.exe` and `SHA256SUMS`; cached 5 minutes; an API error redirects to the releases page, an empty result shows "coming soon".
- Proxy matcher gains `/desktop/confirm` and `/desktop/calendar` by exact path; `/desktop/open`, `/desktop/start-google` and `/desktop/connect-calendar` stay out.
- Windows is "built, not verified" until run on a Windows machine.

## Deviations from the spec

- The exchange endpoint is a better-auth plugin endpoint (so it can use better-auth's own session creation and cookie signing) at `/api/auth/desktop/exchange`, not a standalone `/api/desktop/exchange`. Behavior is unchanged. Task 14 updates the spec text to match.
- The bundled offline page is served from a custom protocol rather than `frontendDist`, because in dev Tauri resolves app URLs to the dev server, which would merge the local and remote trust boundaries. The spec's intent (a separate, locally bundled page with one narrow command) is unchanged.

## Review Focus

1. The same code redeemed twice at once: exactly one wins (Tasks 3, 5).
2. A stale `fern://` link: cold start with no flow, after a password login or sign-out, or while a redemption is in flight (Tasks 6, 10, 14).
3. The browser signed in as a different account than the app, for Google sign-in and Calendar connect, including a switch between page render and Continue (Tasks 7, 11).
4. `/desktop/open` and the other sentinels given a malformed, relative or non-http(s) nested URL, a missing or stale token, or requested from an iframe (Tasks 4, 10, 14).
5. GitHub's release list with only `v*` releases, drafts, prereleases, incomplete desktop releases, nothing at all, an API error, or a higher version on page 2 (Task 13).

## File structure

- `src-tauri/`: `Cargo.toml`, `Cargo.lock`, `tauri.conf.json`, `build.rs`, `stub/` (empty `frontendDist`), `icons/`, `tests/fixtures/sentinel-urls.json`, `src/{main,lib,consts,origin,nav_policy,sentinel,deeplink,flow,exchange,launch,menu}.rs`.
- Web: `prisma/schema.prisma` + migration; `src/test/desktop-tables.test.ts`; `src/server/desktop-auth.ts`; `src/lib/desktop-auth-plugin.ts`; `src/lib/fern/{desktop,desktop-release,calendar-desktop}.ts`; `src/components/fern/desktop-link-interceptor.tsx`; `src/app/desktop/{confirm,calendar}/…`; `src/app/desktop/{open,start-google,connect-calendar}/route.ts`; `src/app/api/health/route.ts`; `src/app/api/desktop/{calendar-intent,calendar-link}/route.ts`; `src/app/download/{page.tsx,mac/route.ts,windows/route.ts}`; edits to `src/lib/auth.ts`, `src/proxy.ts`, `src/components/fern/auth/auth-page.tsx`, `src/components/fern/calendar-sync.tsx`, `src/components/fern/landing/{site-footer,landing}.tsx`, `src/app/layout.tsx`.
- CI: `.github/workflows/desktop-release.yml`, `scripts/check-desktop-workflow.mjs`.

---

### Task 0: Branch, base check, docs, toolchain

**Owner:** Claude (phase 0, before A)

**Files:** Create (commit) the spec and this plan; modify `package.json`, `package-lock.json`.

- [ ] **Step 1:** `git fetch origin && git switch -c feat/desktop-app origin/main`. Run `git diff fix/calendar-sync-and-audit origin/main --stat`; expected empty (main already holds the audit branch's fixes). If not empty, stop and report what differs before continuing. `git status --short` must show no modified or staged tracked files; record the untracked paths already there (`.claude/`, `docs/brand-options/`, the audit-fixes spec and plan) and leave them alone; our files must not collide with any of them.
- [ ] **Step 2:** Create `.git/fern-commit.sh` as shown in the protocol (`chmod +x`), then `.git/fern-commit.sh "docs(desktop): add the desktop app spec and plan" docs/superpowers/specs/2026-12-19-desktop-app-design.md docs/superpowers/plans/2026-12-19-desktop-app.md`; it prints a SHA.
- [ ] **Step 3:** `. "$HOME/.cargo/env"; cargo --version`. If missing, stop and ask the owner to run `! curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y` (installs software outside the repo, so the owner runs it), then re-check. Add both Apple targets: `rustup target add aarch64-apple-darwin x86_64-apple-darwin`. Ask t8 (and t7) to run `. "$HOME/.cargo/env"; cargo --version` and confirm they see the same toolchain.
- [ ] **Step 4:** `npm install -D @tauri-apps/cli@^2`; add scripts `"tauri": "tauri"`, `"desktop:dev": "tauri dev"`, `"desktop:build": "tauri build"`. `npx tauri --version` prints `tauri-cli 2.x`.
- [ ] **Step 5:** Commit `package.json` and `package-lock.json` (path-limited): `chore(desktop): add the tauri cli and scripts`.

### Task 1: Handoff tables and migration

**Owner:** Claude (phase A)

**Files:** Modify `prisma/schema.prisma`; create `prisma/migrations/<timestamp>_desktop_handoff/`, `src/test/desktop-tables.test.ts`.

**Interfaces:** Produces models `DesktopAuthCode { id, codeHash @unique, userId, challenge, state, expiresAt, consumedAt?, createdAt }` and `DesktopCalendarIntent { id, intentHash @unique, userId, expiresAt, consumedAt?, createdAt }`, both with `user User @relation(onDelete: Cascade)`, `@@index([expiresAt])`, `@@map("desktop_auth_code")` / `@@map("desktop_calendar_intent")`; `User` gains both back-relations.

- [ ] **Step 1: Check the target.** Compute the URL Prisma will use (precedence in `prisma.config.ts`: `DIRECT_URL`, `DATABASE_URL_UNPOOLED`, `POSTGRES_URL_NON_POOLING`, `DATABASE_URL`). Print only host and database name (never the password). Expected: host `localhost`, database `fern`; for `.env.test` (read in a subshell), host `localhost`, database `fern_test`. Stop if either is anything else.
- [ ] **Step 2: Write the failing test** `src/test/desktop-tables.test.ts` (imports `@/test/db`): both tables accept a row with a user; `codeHash` and `intentHash` are unique; deleting the user cascades both tables.
- [ ] **Step 3:** Add the models; `npx prisma validate` prints valid. Run `npx prisma migrate dev --create-only --name desktop_handoff`. Read the generated SQL: only `CREATE TABLE`, `CREATE UNIQUE INDEX`, `CREATE INDEX`, `ALTER TABLE ... ADD CONSTRAINT` for the two tables. If it contains `DROP`, a reset or drift warning appears, stop and report.
- [ ] **Step 4:** Apply to dev: `npx prisma migrate dev`. Apply to test inside a subshell: `(set -a; . ./.env.test; set +a; npx prisma migrate deploy)`. `npx prisma generate`.
- [ ] **Step 5:** `npm test -- src/test/desktop-tables.test.ts src/test/db.test.ts`; expected PASS.
- [ ] **Step 6:** Commit schema, migration folder and test (path-limited): `feat(desktop): add tables for sign-in codes and calendar intents`.

### Task 2: Tauri scaffold and cookie spike (GATE)

**Owner:** Codex (phase A; no DB, no Next dev server, no `prisma`)

**Files:** Create `src-tauri/` (`Cargo.toml`, `Cargo.lock`, `tauri.conf.json`, `build.rs`, `stub/.gitkeep`, generated `icons/*`, `src/{main,lib,consts,origin}.rs`, throwaway `src/spike.rs` and `spike/fixture.mjs`); modify `.gitignore` (`src-tauri/target`, `src-tauri/gen`).

**Interfaces:** Produces `consts` (all shared names in Global Constraints) and `origin::origin_for(debug: bool) -> Url` plus `origin::configured() -> Url` (`cfg!(debug_assertions)`).

- [ ] **Step 1: Scaffold first** (`tauri init` skips an existing directory): `npx tauri init --ci --app-name Fern`; set `identifier` `site.fernlife.desktop`, `version` `0.1.0`, `withGlobalTauri` false, empty `beforeDevCommand` and `beforeBuildCommand`, `frontendDist` `./stub`, no windows in `app.windows`, **remove the generated `devUrl`**, and delete the generated default capability and any default permissions or commands. `src-tauri/icons/*` as generated by init belong to this task.
- [ ] **Step 2: Write the failing test:** declare `mod origin;` and `mod consts;` and add a test in `origin.rs`: `origin_for(true)` equals `http://localhost:3000/`; `origin_for(false)` has scheme `https` and host `fernlife.site`. `cargo test --manifest-path src-tauri/Cargo.toml` fails on the missing function.
- [ ] **Step 3:** Implement `consts.rs` and `origin.rs`; the test passes; `cargo build` succeeds.
- [ ] **Step 4 (spike):** `spike/fixture.mjs` is a ~30-line Node server bound to `127.0.0.1` only, on port 39871 (host `127.0.0.1`, not `localhost`, so it can never touch a real `localhost:3000` session): `POST /login` replies with a host-only `Set-Cookie: better-auth.session_token=<random value generated per run>; Path=/; Max-Age=3600; HttpOnly; SameSite=Lax` (Max-Age like better-auth sends) and writes the value to a temp file; `GET /today` replies "signed in <value>" if the cookie is present, else "signed out". `spike.rs` (debug only) builds the window with `WebviewUrl::External("http://127.0.0.1:39871/today")` and an isolated profile: `profile_identifier` with a fresh random ID reused on both launches (WKWebView does not support `data_directory`; this Mac runs a macOS version that supports profile identifiers, and the spike notes if it does not); POSTs `/login` with a Rust HTTP client; builds the cookie with the fixed host `127.0.0.1` and path `/`; installs it with the webview's `set_cookie` on a worker thread; reads it back on a worker thread (never inside an event handler) using `cookies()` filtered by exact name, host, path and value, **not** `cookies_for_url` (which compares domains and does not match an IP host), and cross-checks with the server's "signed in <value>" echo; navigates to `/today`.
- [ ] **Step 5 (verify the gate):** run the fixture, then `npm run desktop:dev` (one process; no `beforeDevCommand`). Pass means: the window shows "signed in <exact value>"; quit and relaunch with the login step skipped and the same `profile_identifier`, and it still shows the exact same value. Then stop the fixture, delete its temp value file, and remove the spike's profile if the platform exposes a removal; otherwise name the leftover profile folder in the report and delete nothing outside it. Record exactly what worked (cookie flags, thread, API names) in the commit body.
- [ ] **Step 6:** Delete `spike.rs` and `spike/`. `cargo test` and `cargo build` still pass.
- [ ] **Step 7:** Commit paths under `src-tauri/` and `.gitignore` (path-limited): `feat(desktop): scaffold the tauri shell and prove cookie install`. If Step 4 failed, do not commit; report `BLOCKED: cookie install failed, <what happened>`.

### Task 3: Code and intent store

**Owner:** Codex (phase B; DB tests allowed)

**Files:** Create `src/server/desktop-auth.ts`, `src/server/desktop-auth.test.ts`.

**Interfaces:** Produces `s256(verifier: string): string`; `issueDesktopCode(i: { userId: string; challenge: string; state: string }): Promise<string>`; `redeemDesktopCode(i: { code: string; state: string; verifier: string }): Promise<{ userId: string } | null>`; `issueCalendarIntent(userId: string): Promise<string>`; `peekCalendarIntent(intent: string): Promise<{ userId: string } | null>` (never consumes); `consumeCalendarIntent(intent: string, userId: string): Promise<boolean>`; `CODE_TTL_MS = 60_000`, `INTENT_TTL_MS = 600_000`. The `issue*` functions purge expired rows.

- [ ] **Step 1: Write failing tests** (style of `src/server/site-likes.test.ts`): `s256("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk")` equals `E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM`; redeem with the right code, state and verifier returns `{ userId }`; second redeem null; wrong verifier null and does not burn the code; wrong state null; expired (fake timers past 60 s) null; two concurrent redeems: exactly one non-null; stored `codeHash` differs from the code; `peekCalendarIntent` does not consume; `consumeCalendarIntent` true once then false; wrong user false and the right user can still consume; expired intent false.
- [ ] **Step 2:** `npm test -- src/server/desktop-auth.test.ts`; expected FAIL.
- [ ] **Step 3:** Implement. Redeem is one `updateMany` with `where` on `codeHash`, `consumedAt: null`, `expiresAt > now`, `state`, `challenge: s256(verifier)`; success when `count === 1`, then read `userId`.
- [ ] **Step 4:** Same command; expected PASS.
- [ ] **Step 5:** Commit (path-limited): `feat(desktop): add the single-use code and calendar intent store`.

### Task 4: Navigation policy and sentinels (Rust)

**Owner:** Claude (phase B; cargo only)

**Files:** Create `src-tauri/src/nav_policy.rs`, `src-tauri/src/sentinel.rs`, `src-tauri/tests/fixtures/sentinel-urls.json`; modify `src-tauri/src/lib.rs`.

**Interfaces:** Consumes `consts`. Produces `pub(crate) enum SentinelAction { StartGoogle, ConnectCalendar { intent: String }, Open { url: Url } }`; `pub(crate) enum NavDecision { Allow, Cancel, Sentinel(SentinelAction) }`; `pub(crate) fn decide(url: &Url, origin: &Url, current_token: Option<&str>, is_offline_page: impl Fn(&Url) -> bool) -> NavDecision`; `pub(crate) fn open_target(url: &Url) -> Option<Url>`. The fixture file lists, for token `TESTTOKEN` and origin `https://fernlife.site`, the exact URLs the web helper produces for each sentinel (the web test in Task 9 asserts the same file).

- [ ] **Step 1: Write failing tests:** configured-origin URLs allow; Turnstile origin allows; the offline page (through a stubbed `is_offline_page` closure) allows; any other origin cancels (https, http, `file:`, `data:`, `javascript:`, custom scheme); each sentinel with the right `t` returns its action; each with a missing, wrong or empty `t`, or `None` current token, cancels; `/desktop/open` with a good nested URL returns `Open`; nested relative, malformed, `javascript:alert(1)`, `file:///etc/passwd`, `ftp://x` all cancel; `/desktop/connect-calendar` without `intent` cancels; a sentinel path on another origin cancels; a test reads `tests/fixtures/sentinel-urls.json` and every URL in it decides to the matching action with token `TESTTOKEN`.
- [ ] **Step 2:** `. "$HOME/.cargo/env" && cargo test --manifest-path src-tauri/Cargo.toml`; expected FAIL.
- [ ] **Step 3:** Implement with the `url` crate and a constant-time token compare; create the fixture.
- [ ] **Step 4:** Same command; expected PASS.
- [ ] **Step 5:** Commit (path-limited): `feat(desktop): add the navigation policy and sentinel parsing`.

### Task 5: Exchange endpoint (better-auth plugin) and health route

**Owner:** Claude (phase C; DB tests allowed)

**Files:** Create `src/lib/desktop-auth-plugin.ts`, `src/lib/desktop-auth-plugin.test.ts`, `src/app/api/health/route.ts`, `src/app/api/health/route.test.ts`; modify `src/lib/auth.ts` (add the plugin before `nextCookies()`).

**Interfaces:** Consumes `redeemDesktopCode`. Produces plugin `desktopExchange()` with `POST /desktop/exchange` (served at `/api/auth/desktop/exchange`), body `{ code, state, verifier }` strings; success `200 {"ok":true}` with a **new** session (created with `ctx.context.internalAdapter.createSession`) and its cookie set by `setSessionCookie(ctx, { session, user })` using the real user and session; every failure, including missing or non-string fields, `400 {"error":"invalid"}`; `Cache-Control: no-store`. `GET /api/health` returns `200 {"ok":true}`, no cookies, `no-store`.

- [ ] **Step 1: Write failing tests** (style of `src/lib/auth.test.ts`; call `auth.handler(new Request(...))` on the mounted path with the same cookie-free POST the shell sends): valid exchange sets a session cookie and `no-store`; the new session token differs from the issuing browser session's; signing out the browser session leaves the desktop session valid and the reverse; wrong verifier, wrong state, expired, reused and missing-field requests all return the identical generic 400; two concurrent exchanges of one code: exactly one 200; `POST /api/auth/one-time-token/verify` and `GET /api/auth/one-time-token/generate` both return 404; no `console` call receives the code, state or verifier; the health route test checks status, body, no `set-cookie`, `no-store`.
- [ ] **Step 2:** `npm test -- src/lib/desktop-auth-plugin.test.ts src/app/api/health/route.test.ts`; expected FAIL.
- [ ] **Step 3:** Implement and mount; add the health route.
- [ ] **Step 4:** Run the two new tests, then `npm test -- src/lib/auth.test.ts`; expected PASS.
- [ ] **Step 5:** Commit (path-limited): `feat(desktop): add the code exchange endpoint and a health route`.

### Task 6: Deep link parser and flow state (Rust)

**Owner:** Codex (phase C; cargo only)

**Files:** Create `src-tauri/src/deeplink.rs`, `src-tauri/src/flow.rs`; modify `src-tauri/src/lib.rs`.

**Interfaces:** Consumes `consts`. Produces `pub(crate) struct DeepLink { pub(crate) code: String, pub(crate) state: String }`; `pub(crate) fn parse_deeplink(raw: &str) -> Option<DeepLink>` (scheme `fern`, host `auth`, empty path, exactly `code` and `state`, base64url charset, lengths 20..=128 and 16..=128); `pub(crate) struct Flow { pub(crate) generation: u64, pub(crate) verifier: String, pub(crate) state: String, pub(crate) challenge: String, pub(crate) cookie_snapshot: Option<String> }` (every field `pub(crate)`); `pub(crate) struct FlowManager` with `start(&self, cookie_snapshot: Option<String>) -> Flow` (supersedes any active flow), `claim(&self, state: &str) -> Option<Flow>` (matches the active unexpired flow but leaves its generation **current**; a second claim of the same flow returns None), `finish(&self, generation: u64)` (clears after install), `cancel(&self)`, `is_current(&self, generation: u64) -> bool`; flow life 5 minutes via an injectable clock.

- [ ] **Step 1: Write failing tests:** parser accepts a valid link; rejects wrong scheme, host, any path, extra, missing or duplicate parameters, bad characters, too short or long values; `start` twice supersedes (first generation not current); `claim` succeeds once for the right state, a duplicate link gets None, and `is_current` stays true after the claim until `finish` or `cancel`; **cancelling an in-flight claim makes `is_current` false**; wrong state returns None and leaves the flow active; a flow past 5 minutes is not claimable; challenge equals S256 of the verifier (RFC 7636 vector).
- [ ] **Step 2:** `. "$HOME/.cargo/env" && cargo test --manifest-path src-tauri/Cargo.toml`; expected FAIL.
- [ ] **Step 3:** Implement. In memory only; no persistence.
- [ ] **Step 4:** Same command; expected PASS.
- [ ] **Step 5:** Commit (path-limited): `feat(desktop): add the deep link parser and sign-in flow state`.

### Task 7: Confirm page and proxy entries

**Owner:** Codex (phase D; DB tests allowed)

**Files:** Create `src/app/desktop/confirm/{page.tsx,confirm-form.tsx,actions.ts,actions.test.ts}`; modify `src/proxy.ts`, `src/proxy.test.ts`.

**Interfaces:** Consumes `issueDesktopCode`, `requireUser`. Produces `confirmDesktopSignIn(input: { expectedUserId: string; challenge: string; state: string }): Promise<{ ok: true; url: string } | { ok: false; error: string }>`. The page reads `c` and `s` from the query, validates their format, and shows "Sign in to the Fern desktop app as <email>?" with Confirm and "Not you? Switch account" (signs out, then `/auth?next=` this same page). The client form navigates to the returned `fern://auth?code=…&state=…` and shows an "Open Fern" button. Matcher gains exactly `/desktop/confirm` and `/desktop/calendar`.

- [ ] **Step 1: Write failing tests:** a page render issues no `desktop_auth_code` row; the action with the displayed user issues one row bound to user, challenge and state and returns the `fern://` URL; the action refuses when the session user differs from `expectedUserId` and creates no row; malformed challenge or state refused; signed out returns the sign-in redirect; `safeNext("/desktop/confirm?c=x&s=y")` returns it unchanged; in `src/proxy.test.ts` (existing `unstable_doesMiddlewareMatch` style): `/desktop/confirm` and `/desktop/calendar` match, `/desktop/open`, `/desktop/start-google` and `/desktop/connect-calendar` do not.
- [ ] **Step 2:** `npm test -- src/app/desktop src/proxy.test.ts`; expected FAIL.
- [ ] **Step 3:** Implement. A Server Action (Next's origin check is the CSRF protection); the page reads session and query under `Suspense`; nothing issues on a GET path.
- [ ] **Step 4:** Same command; expected PASS.
- [ ] **Step 5:** Commit (path-limited): `feat(desktop): add the sign-in confirm page`.

### Task 8: Redemption, launch probe, offline page (Rust)

**Owner:** Claude (phase D; cargo only)

**Files:** Create `src-tauri/src/exchange.rs`, `src-tauri/src/launch.rs`, `src-tauri/offline/index.html`, `src-tauri/capabilities/offline.json`; modify `src-tauri/build.rs`, `src-tauri/src/lib.rs`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock`.

**Interfaces:** Consumes `consts`, `FlowManager`. Produces `pub(crate) struct SessionCookie { pub(crate) name: String, pub(crate) value: String, pub(crate) secure: bool, pub(crate) http_only: bool, pub(crate) same_site: Option<String>, pub(crate) expires: Option<time::OffsetDateTime> }`; `cookie_from_set_cookie(header: &str, host: &str) -> Result<SessionCookie, ExchangeError>` (two allowed names, rejects `Domain`, host comes from the configured origin never the header); `async fn redeem(origin: &Url, code: &str, state: &str, verifier: &str) -> Result<Vec<SessionCookie>, ExchangeError>` (POST JSON to `EXCHANGE_PATH`, no redirects, 10 s timeout; a 200 with no valid session cookie is an error); `async fn probe(origin: &Url) -> bool` (GET `HEALTH_PATH`, 5 s, no cookies); `pub(crate) fn offline_url() -> Url` and `pub(crate) fn is_offline_page(url: &Url) -> bool` (platform-specific exact helpers from Global Constraints); `pub(crate) fn register_offline_protocol<R: tauri::Runtime>(builder: tauri::Builder<R>) -> tauri::Builder<R>` (registers the `fern-offline` scheme serving `offline/index.html` embedded with `include_str!`); the `retry_launch` command (caller label must be `offline` and URL must satisfy `is_offline_page`; on a successful probe it calls the shared `crate::create_main_window(&AppHandle, &Url) -> tauri::Result<tauri::WebviewWindow>` and closes `offline`). Task 8 adds `create_main_window` to `lib.rs` as a minimal builder (label `main`, external `<origin>/today`); Task 10 replaces its body with the fully guarded window (navigation hook, popup denial, initialization script, token and frame handling). Startup and Retry both call this one function, so they cannot differ. The offline page's Retry button calls `retry_launch`.

- [ ] **Step 1: Write failing tests:** `cookie_from_set_cookie` accepts both names and keeps `Secure`, `HttpOnly`, `SameSite`, `Max-Age`; rejects `Domain=…`, another name, an empty value; `redeem` against a local test server: 200 with a cookie returns it, 200 **without** a valid cookie is an error, 400 returns the generic error, a 302 is rejected, a slow server times out; `probe` true for 200, false for 500 and a closed port; `is_offline_page` accepts exactly the platform's offline URL and rejects a different host, a port, another path and the other platform's form; `retry_launch`'s caller check rejects label `main`, a remote-origin URL and a missing URL; the capability file lists only window `offline`, only `allow-retry-launch`, and has no `remote` section, and no other file under `capabilities/` grants anything.
- [ ] **Step 2:** `. "$HOME/.cargo/env" && cargo test --manifest-path src-tauri/Cargo.toml`; expected FAIL.
- [ ] **Step 3:** Implement with `reqwest` (rustls, redirects disabled) and a small in-test HTTP server; declare the command permission through `build.rs`.
- [ ] **Step 4:** Same command; expected PASS.
- [ ] **Step 5:** Commit (path-limited): `feat(desktop): redeem codes in rust and add the offline launch page`.

### Task 9: Desktop client helpers, Google button, link interceptor, inert routes

**Owner:** Claude (phase E; web unit tests; repo-wide `tsc` and `lint` allowed)

**Files:** Create `src/lib/fern/desktop.ts`, `src/lib/fern/desktop.test.ts`, `src/components/fern/desktop-link-interceptor.tsx`, `src/app/desktop/{open,start-google,connect-calendar}/route.ts`, `src/app/desktop/routes.test.ts`; modify `src/components/fern/auth/auth-page.tsx` (Google handler, Google button disabled state, the desktop failure message), `src/app/layout.tsx` (mount the interceptor).

**Interfaces:** Produces `type FernDesktop = { version: string; ready: boolean; token?: string }`; `getFernDesktop(): FernDesktop | null`; `useFernDesktop(): { present: boolean; ready: boolean }` (reads on mount and listens for `fern-desktop-ready`, so either load order works); `desktopUrl(path, params: Record<string,string>, desktop: FernDesktop): string` (`URL` + `searchParams.set`, always `t`, throws when not ready); `googleClickAction(desktop: { present: boolean; ready: boolean }): "browser" | "desktop" | "wait"`; `shouldIntercept(a: { href: string; target?: string }, origin: string): boolean`. Each inert route `GET`s a redirect to `/` with no side effects. `auth-page.tsx` shows "Sign-in didn't finish. Try again." when the URL has `desktop=failed`.

- [ ] **Step 1: Write failing tests:** `desktopUrl` output parses back with the right path, `t` and params, including a nested `url` containing `&`, `?` and `#`; throws when not ready; `googleClickAction` returns `"browser"` without the object, `"desktop"` when ready, `"wait"` when present but not ready; `shouldIntercept` false for a plain same-origin link, true for another origin, for same-origin `target="_blank"` and for `mailto:`; the three inert routes redirect to `/`; **the URLs `desktopUrl` produces for token `TESTTOKEN` and origin `https://fernlife.site` equal the contents of `src-tauri/tests/fixtures/sentinel-urls.json`** (this ties the web and Rust wire formats together).
- [ ] **Step 2:** `npm run test:unit -- src/lib/fern/desktop.test.ts src/app/desktop/routes.test.ts`; expected FAIL.
- [ ] **Step 3:** Implement. The interceptor is one delegated capture-phase `click` listener on `document`, active only when `ready`, that calls `shouldIntercept`, `preventDefault()`, then `window.location.assign(desktopUrl("/desktop/open", { url: a.href }, desktop))`. The Google handler branches on `googleClickAction`; the browser branch keeps the existing `authClient.signIn.social` call and its callback and error URLs unchanged.
- [ ] **Step 4:** Same tests, then `npx tsc --noEmit` and `npm run lint`; expected PASS.
- [ ] **Step 5:** Commit (path-limited): `feat(desktop): add the desktop client helpers and keep the Google button in the browser`.

### Task 10: Shell wiring (Rust)

**Owner:** Codex (phase E; cargo only; edits only `src-tauri/`)

**Files:** Create `src-tauri/src/menu.rs`, `src-tauri/src/orchestrate.rs`; modify `src-tauri/src/lib.rs`, `src-tauri/src/main.rs`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock`.

**Interfaces:** Consumes `nav_policy::decide`, `deeplink`, `FlowManager`, `exchange`, `launch`, `origin`, `consts`. Produces the running app, built entirely in Rust: single-instance registered first with deep-link forwarding on Windows; `fern` scheme registered statically; window-state plugin; Edit menu; macOS reopen from the Dock and from a deep link restores a closed window; close and quit follow platform convention; startup probe (reachable → `create_main_window`; else create the `offline` window at `offline_url()`); `create_main_window` in `lib.rs` is the only place the `main` window is built, with every handler attached; `on_navigation` calling `decide`; popups denied; a static guarded initialization script (`window.self === window.top && location.origin === <origin>`) that sets `window.fernDesktop = { version, ready: false }`; after each trusted top-level load Rust generates a fresh token, stores it as the only current token, and runs a guarded main-frame script that sets `token`, `ready = true` and dispatches `fern-desktop-ready`; invalidate on document replacement only; **on Windows, frame-navigation handling through the WebView2 handle (`with_webview`, `cfg(windows)`) that cancels any frame URL not on the allowlist** (compile-checked in CI, runtime unverified); sentinel handling: `StartGoogle` starts a flow with a snapshot of the webview's session cookie and opens `<origin>/auth?next=<encoded /desktop/confirm?c=<challenge>&s=<state>>` in the default browser, `ConnectCalendar` opens `<origin>/auth?next=<encoded /desktop/calendar?intent=<id>>`, `Open` opens the validated URL; deep links from both launch URL and live open-URL events, once each; on a claimed link the orchestrator runs: read the session cookie and stop if it differs from the flow's snapshot; `redeem`; read the cookie again and stop unless it still equals the snapshot and `is_current`; install; read the installed cookie back and require its value to equal the exchanged value; `finish`; then load `/today`; **any failure loads `<origin>/auth?desktop=failed`**; a flow is cancelled on sign-out, account change (cookie differs from snapshot) and navigation away from the starting sign-in document. Tested pieces: `async fn complete_flow(flow: &Flow, link: &DeepLink, deps: &impl FlowDeps) -> FlowOutcome` in `orchestrate.rs`, where `enum FlowOutcome { Installed, Failed, Discarded }` (`Failed` only while the flow is still current; `Discarded` means a stale, cancelled or superseded result that causes **no install and no navigation at all**), and `trait FlowDeps { async fn session_cookie(&self) -> Result<Option<String>, CookieReadError>; async fn redeem(&self, code: &str, flow: &Flow) -> Result<Vec<SessionCookie>, ExchangeError>; fn is_current(&self, generation: u64) -> bool; async fn install(&self, c: &[SessionCookie]) -> Result<(), ExchangeError>; fn finish(&self, generation: u64); }` (the code comes from `link.code`; a failed cookie read is `Err`, distinct from an absent cookie `Ok(None)`, and fails closed); `auth_url(origin: &Url, next: &str) -> Url`; `failed_url(origin: &Url) -> Url`; `TokenStore { rotate() -> String, invalidate(), matches(&str) -> bool }`; a debug-only delay read from `FERN_DEBUG_EXCHANGE_DELAY_MS`, applied by the real `FlowDeps::redeem`, so the password-login and sign-out races can be reproduced by hand.

- [ ] **Step 1: Write failing tests** with a fake `FlowDeps`: cookie already differs from the snapshot before sending: `redeem` is never called, nothing installs, outcome `Discarded`; cookie changes between send and response (password login or sign-out while the response is delayed): the response is dropped, nothing installs, outcome `Discarded`; flow superseded or cancelled during the call: `Discarded`, and the fake records no install and no navigation request; a cookie read that errors while the flow is current: outcome `Failed` and `redeem` is not called; installed value differs from the exchanged value while current: `Failed` (the caller loads `/auth?desktop=failed`); `redeem` receives `link.code`; happy path installs once, calls `finish(generation)` and returns `Installed`; `auth_url` encodes `next` and round-trips; `failed_url` equals `<origin>/auth?desktop=failed`; `TokenStore::rotate` returns a new token each time and the old one stops matching; a cancelled sentinel does not call `invalidate`, a document replacement does (test the small function that decides); the caller that maps `FlowOutcome` to navigation is a tested function `fn navigation_for(outcome: &FlowOutcome, origin: &Url) -> Option<Url>`: `Installed` gives `<origin>/today`, `Failed` gives `<origin>/auth?desktop=failed`, and `Discarded` gives `None` so the current page is left alone.
- [ ] **Step 2:** `. "$HOME/.cargo/env" && cargo test --manifest-path src-tauri/Cargo.toml`; expected FAIL.
- [ ] **Step 3:** Implement the wiring; keep logic in the tested pure helpers.
- [ ] **Step 4:** Tests and `cargo build` pass. Add a debug-only menu item "Debug: frame test" that, from the live trusted `main` document (current token present), evals a script appending iframes to absolute sentinel URLs on the configured origin with a stale token and with no token, an external URL and the Turnstile origin, and logs counters of browser opens and flows started to stderr. Expected counters for the sentinel and external iframes: zero. Smoke: start `npm run dev`, then `npm run desktop:dev`; the window loads Today or the sign-in page and the menu works. The full run happens in Task 14.
- [ ] **Step 5:** Commit (path-limited): `feat(desktop): wire the shell together`.

### Task 11: Calendar connect through the browser

**Owner:** Codex (phase F; DB tests allowed; no repo-wide `tsc`/`lint`; `npx eslint <own paths>` only)

**Files:** Create `src/app/api/desktop/calendar-intent/route.ts`, `src/app/api/desktop/calendar-link/route.ts`, `src/app/desktop/calendar/{page.tsx,continue-form.tsx}`, `src/lib/fern/calendar-desktop.ts`, and a test file beside each; modify `src/components/fern/calendar-sync.tsx`.

**Interfaces:** Consumes `issueCalendarIntent`, `peekCalendarIntent`, `consumeCalendarIntent`, `useFernDesktop`, `desktopUrl`. Produces `POST /api/desktop/calendar-intent` → `{ intent }` (401 JSON signed out); `/desktop/calendar?intent=<id>` (does not consume; mismatch shows only the browser's own identity and Switch account, never the app's account); `POST /api/desktop/calendar-link` body `{ intent }` which in one request reads the session user, consumes the intent only if it belongs to that user, calls `auth.api.linkSocialAccount` with the same headers, provider google, the Calendar scope, `access_type=offline`, `prompt=consent`, `callbackURL` `/settings?tab=connections&calendar=connected&from=desktop` and `errorCallbackURL` `…&calendar=error&from=desktop`, forwards the OAuth state cookie, and returns `{ url }`. `calendar-desktop.ts` exports pure functions `connectAction(desktop: { present: boolean; ready: boolean }): "browser" | "desktop" | "wait"` and `returnToFernVisible(params: { from: string | null; flag: string | null }, status: "ACTIVE" | "NOT_CONNECTED" | "NEEDS_RECONNECT"): boolean`. In `calendar-sync.tsx`: Connect is disabled when `present && !ready`; when ready it calls the intent route then navigates with `desktopUrl("/desktop/connect-calendar", { intent }, desktop)` and shows "Finish connecting in your browser, then come back"; on window focus it re-reads **both** status and calendar data; "Return to Fern" shows only when `from=desktop`, `calendar=connected` **and** the freshly read status is `ACTIVE`; browser behavior unchanged.

- [ ] **Step 1: Write failing tests:** intent route 401 signed out, an intent signed in; page GET leaves the intent unconsumed; mismatch page shows the browser's email and not the app account's; link route with the right user consumes once and returns a URL, and the `linkSocialAccount` input (spy via a stubbed provider injected like `auth.test.ts`) carries the `from=desktop` callbacks; replay fails; forged intent fails; wrong user fails without consuming; **session user changes between page render and Continue**: fails safely and does not consume; the OAuth state cookie is present in the forwarded response; `connectAction` returns browser, desktop, wait; `returnToFernVisible` true only for `from=desktop` + `connected` + `ACTIVE`, false for a resolved action whose status is not ACTIVE, false without `from=desktop`.
- [ ] **Step 2:** `npm test -- src/app/api/desktop src/app/desktop/calendar src/lib/fern/calendar-desktop`; expected FAIL.
- [ ] **Step 3:** Implement; session and query reads under `Suspense`.
- [ ] **Step 4:** Same command, `npx eslint <own paths>`; expected PASS.
- [ ] **Step 5:** Commit (path-limited): `feat(desktop): connect google calendar through the browser`.

### Task 12: Release workflow, icons, packaged smoke build

**Owner:** Codex (phase G; no DB tests)

**Files:** Create `.github/workflows/desktop-release.yml`, `scripts/check-desktop-workflow.mjs`, `src-tauri/icons/*`; modify `src-tauri/tauri.conf.json`, `package-lock.json` only if `tauri icon` needs it.

**Interfaces:** Produces the workflow: triggers `push` tags `desktop-v*`, `workflow_dispatch` (build only), `pull_request` paths `.github/workflows/desktop-release.yml` and `src-tauri/**` (build only); build matrix `macos-latest` (installs both Apple targets; `tauri build --target universal-apple-darwin --bundles dmg`) and `windows-latest` (`--bundles nsis`), each uploading its installer as a named artifact; a tag guard step that runs only when `github.event_name == 'push'` on a `desktop-v*` tag and requires the tag to equal `desktop-v<version in tauri.conf.json>`; one `publish` job with `needs: [build]` and `if: github.event_name == 'push' && startsWith(github.ref, 'refs/tags/desktop-v')`, `permissions: contents: write`, which downloads both artifacts, writes `SHA256SUMS`, creates a **draft** release, then publishes it with `make_latest=false`. `scripts/check-desktop-workflow.mjs` exits non-zero unless those properties hold.

- [ ] **Step 1: Write the failing check first** (`scripts/check-desktop-workflow.mjs`, plain string and structure assertions, no new dependency): has the three triggers; build matrix has both OS entries; publish job has `needs` on build, an `if` containing both `github.event_name == 'push'` and the `refs/tags/desktop-v` prefix (so a `workflow_dispatch` run on a matching tag stays build-only), `contents: write`, a draft step and `make_latest=false`; the tag guard is conditional on tag pushes; no step creates or edits a release outside the publish job; `node scripts/check-desktop-workflow.mjs` fails because the workflow is missing.
- [ ] **Step 2:** Write the workflow; the check passes. Also run `actionlint` if installed.
- [ ] **Step 3:** Generate icons from one square source derived from `public/brand` or `public/icons` with `npx tauri icon`, set the bundle config (`signingIdentity: "-"`, targets `dmg` and `nsis`), run `npm run desktop:build` on this Mac. A `.dmg` appears under `src-tauri/target/release/bundle/dmg/`; if the dmg step fails, produce a zipped `.app` for both the workflow and the release (the download page accepts `.dmg` or `.app.zip`) and report it.
- [ ] **Step 4:** `codesign -dv --verbose=2 <built .app>` shows `Signature=adhoc`; the app launches and shows a window.
- [ ] **Step 5:** Commit (path-limited): `ci(desktop): build and publish the desktop app on a desktop-v tag`. Do not push a tag.

### Task 13: Download page and release lookup

**Owner:** Claude (phase F; web unit tests only; no repo-wide `tsc`/`lint`; `npx eslint <own paths>` only)

**Files:** Create `src/lib/fern/desktop-release.ts`, `src/lib/fern/desktop-release.test.ts`, `src/app/download/{page.tsx,mac/route.ts,windows/route.ts,routes.test.ts}`; modify `src/components/fern/landing/site-footer.tsx`, `src/components/fern/landing/landing.tsx`.

**Interfaces:** Produces `type GhAsset = { name: string; browser_download_url: string }`; `type GhRelease = { tag_name: string; draft: boolean; prerelease: boolean; assets: GhAsset[] }`; `pickLatestDesktopRelease(releases: GhRelease[]): { version: string; mac: string; windows: string } | null` (highest stable `desktop-vX.Y.Z` by SemVer; needs `.dmg` or `.app.zip`, a `-setup.exe` and `SHA256SUMS`); `fetchDesktopRelease(): Promise<{ status: "ok"; release: NonNullable<ReturnType<typeof pickLatestDesktopRelease>> } | { status: "empty" } | { status: "error" }>` (reads **every** page of `GET https://api.github.com/repos/beefysalad/fern/releases?per_page=100`, combines them, then picks; `revalidate: 300`). Routes: `ok` → 302 to the asset; `empty` → redirect to `/download` (page shows "coming soon"); `error` → redirect to `https://github.com/beefysalad/fern/releases`.

- [ ] **Step 1: Write failing tests:** picks the highest SemVer when an older tag was created later; `0.10.0` beats `0.9.0`; ignores `v*` releases, drafts and prereleases; ignores a desktop release missing the installer or `SHA256SUMS`; accepts `.app.zip` for macOS; empty list and only-`v*` list give null; a higher eligible version on **page 2** wins over page 1 (stub `fetch` with two pages); a failing `fetch` gives `error`, an empty result gives `empty`; the routes redirect as specified; the page shows both buttons, the unsigned note, and the macOS (Open Anyway) and Windows (SmartScreen) first-launch steps.
- [ ] **Step 2:** `npm run test:unit -- src/lib/fern/desktop-release.test.ts src/app/download/routes.test.ts`; expected FAIL.
- [ ] **Step 3:** Implement; the page reuses the landing page's components and styles (read `landing.tsx` and `site-footer.tsx` first); the visitor's OS is highlighted from the user agent on the server; add the footer link in "Get started" and one quiet landing link.
- [ ] **Step 4:** Same tests plus `npx eslint <own paths>`; expected PASS.
- [ ] **Step 5:** Commit (path-limited): `feat(download): add the desktop download page and release lookup`.

### Task 14: Whole-branch verification, end-to-end on a dev bundle, spec sync, final review

**Owner:** Claude (phase H), then Codex reviews read-only

**Files:** Modify the spec (deviations) and `README.md` (a short "Desktop app" section: run and build commands, the unsigned first-launch note).

- [ ] **Step 1:** Update the spec text from `/api/desktop/exchange` to `/api/auth/desktop/exchange` and for the offline page protocol, add the README section. Commit (path-limited): `docs(desktop): document the desktop app and the exchange path`.
- [ ] **Step 2:** Run everything: `npm test`, `npm run test:unit`, `npx tsc --noEmit`, `npm run lint`, `npm run build`, `cargo test --manifest-path src-tauri/Cargo.toml`, `node scripts/check-desktop-workflow.mjs`. Expected: all pass; report any failure verbatim.
- [ ] **Step 3: Build a separate dev bundle** (macOS deep links need an installed bundle, and a release bundle points at production): `npm run desktop:build -- --debug --config '{"identifier":"site.fernlife.desktop.dev","productName":"Fern Dev"}'`, install it as `/Applications/Fern Dev.app` (macOS deep-link tests need /Applications; first `ls /Applications | grep -i fern` and never overwrite an existing app; the dev bundle has its own name and identifier; both builds register `fern`, so keep only the dev bundle installed during the test and confirm with `open 'fern://auth?code=x&state=y'` that Launch Services opens Fern Dev before recording any deep-link pass), run `npm run dev`, and run the spec's checklist against it: launch the packaged dev app with `npm run dev` stopped so `localhost:3000` is unreachable and see the offline page, then start `npm run dev` and press Retry (the `main` window opens; click Google sign-in in it and confirm the browser opens, proving the token and handlers also exist after Retry; also confirm `retry_launch` called from the `main` window's console is denied); email sign-in; Google sign-in from a cold start and with the app running; an expired link; a replayed link; **a stale link on cold start with no flow**; a link arriving after a password login and after a sign-out while a redemption is delayed; Google sign-in where the browser is signed in as another account and the person uses "Not you? Switch account" before confirming, and where the account is switched in another tab before pressing Confirm (the action refuses); Calendar connect including the browser signed in as another account; the delayed-response races with `FERN_DEBUG_EXCHANGE_DELAY_MS` set; the "Debug: frame test" menu item (iframes requesting each sentinel with stale and absent tokens, an external URL and Turnstile: counters show no browser opens and no flows started), and the Turnstile iframe loading on email sign-in; a plain external link, a Terms/Privacy link and a `_blank` link each opening the default browser; a `javascript:` and a `file:` link doing nothing; token rotation on reload and not on a cancelled sentinel; `ready` gating (buttons inactive until ready); service worker behavior; `next` surviving a failed password attempt and a verification resend; window position remembered; sign-out. Record pass or fail per item; anything needing Google credentials or Windows is "not verified". Remove `/Applications/Fern Dev.app` afterwards.
- [ ] **Step 4:** Send t7 a read-only whole-branch review: `git diff origin/main...HEAD` against the spec, reply `VERDICT: PASS` or `VERDICT: FAIL` with blocking problems only. Fix and repeat until PASS.
- [ ] **Step 5:** Report to the owner: what passed, what was not verified (Windows, live Google), and ask whether to push and open a PR. No push, PR or tag without their answer.
