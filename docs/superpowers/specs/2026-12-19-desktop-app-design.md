# Fern desktop app (Tauri shell): design

Status: revision 7, after seven reviews by Codex (six FAILs with 8, 7, 4, 2, 2 and 2 findings, all addressed, then PASS). Nothing is built yet.

## Intent and why

The owner wants the option of a native Fern app, so people are not limited to opening a browser tab. It is an option, not a replacement: the website stays the main product. The owner does not yet know whether anyone beyond themselves will use it, so the first version must be cheap to build and keep running, and must not need paid accounts (no Apple Developer account, no Windows certificate).

The desktop app is a thin native window around the hosted Fern site (`https://fernlife.site`). It is downloaded from Fern's own website, the way Kaze (`../kaze-terminal`) is downloaded from its site.

## Goals

1. Fern runs in its own window with its own Dock/taskbar icon and Cmd-Tab / Alt-Tab entry, on macOS and Windows.
2. Downloadable from a `/download` page on the Fern website, with no build step for the person downloading.
3. Everything that works in the browser works in the app, including email/password sign-in, Google sign-in, and connecting Google Calendar.
4. Releases are built by GitHub Actions on a version tag, with no local build needed.
5. A web deploy updates the app's content immediately. Users never update the app to get web changes.

## Non-goals (this spec)

- Offline use. The app needs a connection and shows a friendly "can't reach Fern" page with Retry on launch if offline.
- Tray or menu-bar item, global Quick add hotkey, native notifications (a separate follow-up spec, "option B").
- Auto-update of the shell. The download page always serves the newest build.
- Apple notarization, Windows code signing, Linux, iOS, Android, Windows ARM.
- Any change to what the web app does for browser users.

## Anti-goals (a failure even if it technically works)

- Giving the remote site native powers. Passwords (the vault) is on the same origin as everything else, so any native access granted to the page is access granted to it.
- Breaking sign-in for browser users while adding the desktop path.
- Letting a link, a log line or another program on the machine sign someone in as someone else.
- Making releases of the website and releases of the app interfere with each other.

## Constraints found in the repo and environment

- Fern is a server-rendered Next.js 16 app (Prisma, Postgres, better-auth 1.7.30) on Vercel at `fernlife.site`. It cannot be exported as static files, so the app loads the hosted site.
- Fern is already an installable PWA (`src/app/manifest.ts`, `public/sw.js`). Tauri is chosen over the PWA for a downloadable, separately identifiable app and, later, native features.
- `src/proxy.ts` only checks that a session cookie exists (real checks are in `requireUser()`). Signed-out visitors on app routes go to `/auth?next=<path+query>` (`next` is left off for exactly `/today`); signed-in visitors on `/` and `/about` go to `/today`. The proxy matcher lists app routes explicitly, so any new signed-in route must be added to it. `/download` stays out of it (public).
- `safeNext` (`src/lib/fern/safe-next.ts`) is the only way a destination survives sign-in. It allows same-site paths and rejects `/auth` and `/auth/*`. Both `src/app/auth/page.tsx` and `auth-page.tsx` use it, and any other query parameter on `/auth` is dropped. So anything that must survive sign-in has to live inside `next`, at a path outside `/auth`.
- Google blocks OAuth inside embedded webviews. Google sign-in (`authClient.signIn.social`) and Calendar connect (`authClient.linkSocial`, then the `calendar=connected` callback that runs `connectCalendarAction`) cannot run in the app's window. better-auth also ties an OAuth round trip to the browser that started it, so "catch the Google redirect and open it externally" fails. These flows start in the system browser.
- better-auth's one-time-token plugin (installed, not enabled) is **not suitable as is**: it stores the signed-in session's own token and returns that same session on verify (so the browser and the app would share one session, and signing out in either kills both); `POST /api/auth/one-time-token/verify` takes the token alone, so a wrapper that checks a nonce can be bypassed by calling the endpoint directly; `disableClientRequest` only guards generation; expiry is configured in minutes. It stays disabled.
- Tauri's `user_agent` setting replaces the whole user agent string, so a suffix cannot simply be appended in config.
- Tauri's navigation and new-window hooks see document loads and popups, not Next.js client-side routing (`router.push`).
- `frontendDist` does not fall back by itself when a remote URL fails, and Tauri's page-load events only report Started and Finished.
- The repo is public (`beefysalad/fern`). `.github/workflows/release.yml` creates bare releases for tags `v*` with no files. GitHub marks a new release "latest" by default, so desktop releases must explicitly not be, and the website must not rely on `releases/latest`.
- No Rust toolchain on the owner's Mac (`rustc`, `cargo` missing); Xcode command line tools present. Builds that matter happen in CI. Local development needs `rustup`, which the plan tells the owner to install.
- No Apple or Windows signing.

## Approaches considered

| | What | Trade-off |
|---|---|---|
| **A. Thin shell (chosen)** | Tauri window loading the hosted site; system-browser Google flow; release pipeline; download page | Smallest real downloadable app. No native extras. |
| B. Shell plus tray, global Quick add, notifications | A plus native features | +2 to 3 days, worthwhile only if used. Deferred to its own spec. |
| C. PWA only, with an install guide | No Tauri | Nearly free, but not a downloadable app. |
| Dropped: bundle Fern for offline use | Local frontend plus sync | Fern renders on the server; this is a second client and a sync system. |

The owner chose A. Tauri 2 is the framework (Electron was rejected earlier for size).

## Design

### 1. Layout, identity, startup

- `src-tauri/` in this repo (Rust crate plus `tauri.conf.json`), a `tauri` npm script, no separate repo.
- Product name `Fern`, bundle identifier `site.fernlife.desktop`, its own version starting at `0.1.0`, independent of `package.json`.
- One window, remembered size and position (window-state plugin), sensible default and minimum size.
- **Configured origin.** One constant per build profile: `https://fernlife.site` for release builds, `http://localhost:3000` for dev builds. Every URL the shell opens, matches or sends credentials to derives from it. A dev build never talks to production, and a release build never talks to localhost.
- **Startup and fallback.** At launch the Rust shell probes the configured origin itself (a credentialless request to a tiny dedicated endpoint, `/api/health`, added if missing; short timeout; no CORS involved because Rust, not a page, makes the request). If it answers, the window loads `<origin>/today`. If not, the window loads a small bundled offline page ("Can't reach Fern", no Fern data) with a Retry button. This is the only local page the shell allows. It is served from a custom `fern-offline` protocol (`fern-offline://localhost/` on macOS, `http://fern-offline.localhost/` on Windows), never from a dev server. Retry calls the single command described in section 3. A page that fails after startup shows the webview's own error; accepted for v1.
- **Recognizing the desktop app, and the dispatch token.** Tauri runs registered initialization scripts in every frame on Windows, and on any origin the window visits, so the script must guard itself. In two steps:
  1. A static initialization script, which begins with `if (window.self !== window.top || location.origin !== <configured origin>) return;`, sets `window.fernDesktop = { version, ready: false }` before page scripts run. Nothing else is in it, and no token.
  2. After each trusted top-level document finishes loading (the configured origin, main frame), Rust generates a fresh high-entropy token, remembers it as the only current one, and runs a second guarded script in the main frame that sets `window.fernDesktop.token` and `ready = true`. Rust invalidates the stored token whenever the top-level document is replaced (a new load or a reload), and not when a sentinel navigation is cancelled, since a cancelled load never replaced the page.
  The web code switches to desktop behavior only once `ready` is true; until then the desktop buttons are inactive. Browsers never have the object. The user agent is untouched. Scope of the guarantee: the token keeps untrusted cross-origin and sandboxed frames from triggering shell actions. Same-origin scripts can read it, which is acceptable because they are Fern's own code.
- Icons generated from one square source derived from `public/brand` / `public/icons`; exact source is the builder's call.

### 2. Navigation policy (in Rust)

- Only the configured origin, the Cloudflare Turnstile origin (see below) and the bundled launch page may load.
- **Sentinel paths.** Three exact same-origin paths are intercepted and cancelled before the same-origin allow rule runs: `/desktop/start-google`, `/desktop/connect-calendar` and `/desktop/open`. The web code reaches them with `window.location.assign(...)` (a real document load; client-side `router.push` would never reach the shell). Every sentinel URL is made by one shared helper, `desktopUrl(path, params)`, which builds it with `URL` and `searchParams.set`, always including `t=<token>`; no call site assembles a sentinel by hand. The shell acts only if `t` equals the current top-level document's token (section 1). Because a URL-only hook cannot tell a subframe from the top-level document, the token is what proves the request came from the top-level Fern page. The shell never loads a sentinel. A test feeds the URLs the helper produces, from real clicks, to the Rust parser.
- **One rule, no frame detection needed.** The native hook cannot reliably tell a subframe load from a top-level click (WebKit's hook passes only the URL). So the policy is frame-agnostic: a navigation is allowed only if its URL is on the configured origin or on the small allowlist (Cloudflare Turnstile's origin, which email sign-in loads in an iframe). Any other URL is **cancelled**, whether it came from an iframe or a click. It is never sent to the browser from this hook, so an iframe can never open the browser.
- **External links go through a same-origin route, not a popup.** WebKit can run the navigation filter on a `target="_blank"` link before it creates a popup, so a filter that cancels external URLs could suppress the popup hook entirely. So in the desktop app (`window.fernDesktop` present), the web code installs one delegated click handler that catches clicks on any link to another origin, or any `target="_blank"` link (Terms and Privacy on the sign-in page included), and navigates to `/desktop/open` with `url=<absolute URL>` through `desktopUrl`. That path is same-origin, so the filter lets it through, and the shell intercepts it like the other sentinels: it cancels the load, validates the nested URL in Rust (absolute `http` or `https` only; `file`, `data`, `javascript`, custom schemes and anything else are dropped and never handed to the OS), and opens it in the default browser. If `/desktop/open` is ever loaded directly (in a normal browser, say), the route does nothing and redirects to `/`.
- **Popups:** the shell denies window creation outright. Fern's own code should not call `window.open`; the builder audits for it and routes any occurrence through `/desktop/open`.
- **Frames on Windows.** On macOS the URL hook sees frame loads as well as top-level ones, so the rule above applies to both. WebView2 reports child-frame navigation through separate events, so on Windows the builder must either handle the frame navigation events (through Tauri's access to the underlying webview) or add a tested `frame-src` policy (`'self'` plus the Turnstile origin) to Fern's responses. This is defense in depth: the app exposes no native bridge, so a stray framed page has nothing to reach. If neither is done before the first Windows release, the Windows build ships with this gap written down, not hidden.
- Turnstile being allowed at top level too is harmless: Fern never links to it, and it carries no Fern data.
- The opener plugin's automatic click handling is not installed.

### 3. Permissions

- The remote origin gets no Tauri capabilities and no IPC commands; `withGlobalTauri` is off. Reason: the page includes Passwords.
- The bundled offline page, and only it (matched by its local origin), gets one capability: a `retry_launch` command that repeats the startup probe and, if it succeeds, loads the start URL. This is enforced, not assumed: the command is declared in the app manifest and granted only to a permission scoped to the bundled page's local origin, and the command itself checks that its caller is that page. `withGlobalTauri` being off is not what protects it.
- The shell never injects credentials into any page's JavaScript. The only injected value is the per-document dispatch token, which can do nothing except ask the shell to open the browser, start the Google handoff or open a validated link.

### 4. Menu, window, single instance

- Standard application menu including Edit (copy, paste, undo, select all); macOS text fields need it.
- Quit and close follow platform convention. On macOS, reopening from the Dock or a deep link restores a closed window.
- Single instance, registered first, with the plugin's deep-link support enabled on Windows (so a second launch forwards its `fern://` link to the running copy and exits).

### 5. Sign-in

**Email and password** work in the window unchanged. Cookies persist in the webview's normal storage.

**Google sign-in** is a PKCE-style handoff between the browser and the app. It does not use the one-time-token plugin. A "flow" is the pair (verifier, state) created by the app.

1. The existing "Continue with Google" button stays, in the browser and in the app (the browser the app opens must still show it). Only its click handler branches. With `window.fernDesktop` it navigates to `/desktop/start-google` through `desktopUrl`. Without it, the existing `authClient.signIn.social` call and its callback and error URLs run exactly as today.
2. The shell cancels that load and creates a flow in memory: `verifier` (32 random bytes) and `state` (random). It opens in the default browser: `<origin>/auth?next=<encoded /desktop/confirm?c=<S256(verifier)>&s=<state>>`. Only the challenge and state are in that URL. `next` survives retries and email callbacks and passes `safeNext` because `/desktop/confirm` is outside `/auth`.
3. In the browser the person signs in any way they like. If already signed in, `/auth` forwards straight to `next`.
4. `/desktop/confirm` (new page, added to the proxy matcher by exact path, session checked on the server) shows "Sign in to the Fern desktop app as <email>?" with Confirm and "Not you? Switch account". Nothing is issued on page load or prefetch. Confirm is a CSRF-protected POST that carries the account it displayed; the server re-reads the current session and refuses if it is a different user (another tab may have switched accounts). It stores a **single-use code**, hashed, bound to user id, challenge and state, expiring in 60 seconds, then redirects to `fern://auth?code=<code>&state=<state>`.
5. The OS opens the app with that link. The shell validates it strictly: scheme `fern`, host `auth`, no path, exactly the parameters `code` and `state`, expected characters and lengths. It ignores it unless `state` matches a pending flow. Unsolicited or duplicate links are ignored.
6. **Rust, not page script, redeems the code.** The shell sends `POST <configured origin>/api/auth/desktop/exchange` with `{ code, state, verifier }` as a JSON body, rejecting any redirect (production is HTTPS only; the development origin is plain `http://localhost`). Fern's session cookie is host-only (no `Domain`), so the shell does not copy attributes blindly. It accepts only the expected better-auth session cookie name(s), rejects any `Set-Cookie` that carries a `Domain` or an unexpected name, derives the host from the fixed configured origin, and builds the cookie with that host, path `/`, and the `Secure`, `HttpOnly`, `SameSite` and expiry values the server sent. It installs it through Tauri's cookie API on a worker thread, then confirms the cookie is readable for `<origin>/today` before loading that page. If any step fails the app shows "Sign-in didn't finish. Try again." The first task of the build plan is a throwaway spike that proves this cookie install works on macOS (and later Windows); the design is revisited if it does not.
7. `/api/auth/desktop/exchange` (a better-auth plugin endpoint, so it can use better-auth's own session creation and cookie signing) atomically consumes the code (one concurrent redemption wins), checks expiry, that `state` equals the stored state, and that `S256(verifier)` equals the stored challenge. It then creates a **new, separate** session for that user through better-auth's session creation and sets its signed cookie. The response is `Cache-Control: no-store`; no code, state, verifier or token is logged. Any failure returns one generic error and the app shows "Sign-in didn't finish. Try again."

What this does and does not protect:
- The verifier is created in the app and sent once, to the server, over TLS. The short-lived code does appear in the custom-URL link, which other software on the machine might read. The code alone is useless without the verifier and matching state.
- The app and the browser hold separate sessions. Signing out in one does not end the other.
- Nothing in the generic one-time-token endpoints is enabled, so there is no direct-call bypass.

**Flow lifetime and cancellation.** Only one flow is active at a time, each with a generation number; starting a new flow supersedes the old. A flow lives in memory for 5 minutes. At flow start the shell records a snapshot of the app webview's current session cookie (or its absence). It is cancelled when the app webview navigates away from the sign-in document that started it, and, as the check that does not depend on any signal, the shell compares the webview's session cookie with the snapshot twice: before sending the exchange, and again after the response arrives and just before installing anything. If the cookie changed (a password login or sign-out happened meanwhile) or the generation is stale, it installs nothing and discards the response. If the app quits and restarts first, a link that arrives on cold start finds no pending flow: the app opens Fern normally (signed in as before, or on the sign-in page), ignores the link, and the person starts again. The `fern` scheme is registered statically, and the shell reads both the launch URL and live open-URL events, handling each once.

**Sign-out** in the app ends the app's session only. Emailed links (verify email, reset password) open in the default browser; the person then signs in to the app. Accepted for v1.

Web code touched: `auth-page.tsx` (handler branch only), `src/proxy.ts` (add only `/desktop/confirm` and `/desktop/calendar` to the matcher; `/desktop/open` and `/desktop/start-google` stay out so a direct visit is inert and never bounces to sign-in), new `/desktop/confirm` page and action, new `/api/auth/desktop/exchange` (better-auth plugin) and `/api/health` routes, and one new table (or verification-row use) for hashed single-use codes.

### 6. Connecting Google Calendar

The existing browser flow stays (`linkSocial` with its callback to `/settings?tab=connections&calendar=connected`, which runs `connectCalendarAction`). The app only gets it into a browser safely, and never trusts a user id supplied by the caller.

1. In the app, the Connect button first calls `POST /api/desktop/calendar-intent` (signed in, same origin). The server mints an opaque, single-use **intent** bound to the app session's user, expiring in 10 minutes. The page then navigates to `/desktop/connect-calendar` with `intent=<id>` through `desktopUrl`.
2. The shell cancels that load and opens `<origin>/auth?next=<encoded /desktop/calendar?intent=<id>>` in the default browser.
3. `/desktop/calendar` (new page, added to the proxy matcher by exact path) shows what will happen and a Continue button. It does not consume the intent and starts nothing on load or prefetch. If the intent's user is not the browser's signed-in user, it shows only the browser's own identity ("This browser is signed in as X, which isn't the account in the Fern app") with Switch account, and never names or looks up the app's account.
4. Continue posts to a new server endpoint, `/api/desktop/calendar-link`. In that one request the server reads the current session user, consumes the intent only if it belongs to that user (not on a mismatch, not on a replay), and calls better-auth's link-social on the server with the same request headers, so the account being linked is the one the intent was checked against and the OAuth state cookie is set on the response. It returns the Google address for the browser to go to, with the existing callback and error URLs plus a `from=desktop` marker. There is no gap between the identity check and the link in which another tab could switch accounts.
5. The settings callback runs `connectCalendarAction` exactly as today. When `from=desktop` is present it also shows "Return to Fern", on success only; on failure it shows the existing error and a way to retry. Ordinary browser use is unchanged.
6. The app re-reads connection status and calendar data whenever its window regains focus.

### 7. Release pipeline

- New workflow `.github/workflows/desktop-release.yml`; the existing `release.yml` is untouched (its `v*` filter does not match `desktop-v*`).
- Triggers: tag `desktop-v*` publishes; manual run builds only; pull requests touching the workflow or `src-tauri/` build only.
- Builds: macOS universal (Apple Silicon and Intel) `.dmg` and Windows x64 NSIS `.exe` setup. If the `.dmg` step proves unreliable on the runner, fall back to a zipped `.app` for both the build and the download page (decided together, not per-file).
- Checks the tag equals `desktop-v<version in tauri.conf.json>`.
- **One publish job, after both builds succeed.** It uploads both installers and a `SHA256SUMS` to a draft release `desktop-vX.Y.Z`, then publishes it with `make_latest=false`. Published releases are never edited, rebuilt in place, or overwritten. There is no rolling release.

### 8. Signing

- macOS: ad-hoc signed (`signingIdentity: "-"`), required for the app to launch on Apple Silicon. Not notarized. Windows: unsigned.
- First launch needs one extra step on each (see the download page). Same as Kaze today. Revisit once people other than the owner use it.

### 9. Download page and links

- New public route `/download`, built from the landing page's existing components and styles (not in the proxy matcher, so reachable signed in or out).
- Two buttons, macOS and Windows x64, with the visitor's OS highlighted. They link to `/download/mac` and `/download/windows`, small route handlers that ask GitHub's public API (paging past the website's own `v*` releases) for the **highest stable desktop SemVer** among published, non-draft, non-prerelease `desktop-v*` releases that have both installers and `SHA256SUMS`, then redirect (302) to that asset. Highest version, not most recently created, so rerunning an old tag cannot downgrade the downloads. The lookup is cached for a few minutes. If GitHub cannot be reached, or no desktop release exists yet, the handler redirects to a "coming soon" state on `/download` (before the first release) or the releases page (on an error).
- A "first time opening it?" section: macOS (open the dmg, drag to Applications, open it, then Privacy & Security > Open Anyway) and Windows (SmartScreen: More info, Run anyway; Smart App Control can block unsigned apps with no way past). An honest line that the app is unsigned and why.
- Linked from the footer ("Get started" column) and one quiet link on the landing page; not a landing redesign. No download counter in v1.

### 10. Verification

- **Web (vitest, repo style):** exchange accepts a valid code and verifier; rejects expired, reused, wrong-verifier, wrong-state and missing-code cases; two concurrent redemptions: one wins; the code is useless without the verifier (intercepted-link test); the generic one-time-token endpoints are not mounted (direct-call test); signing out in the browser leaves the app session alive and the reverse; `/desktop/confirm` issues nothing on GET and refuses a Confirm whose current session user differs from the one displayed; the exchange rejects a wrong state as well as a wrong verifier; `/desktop/calendar` blocks a user mismatch and never reveals the app's account, and a forged or reused intent fails; "Return to Fern" appears only on a successful desktop-marked callback; the Google button still works in a normal browser; switching accounts between rendering `/desktop/calendar` and pressing Continue fails safely and does not consume the intent; the latest-release lookup picks the highest desktop version, skips drafts, prereleases and `v*` releases, and handles an empty list; the desktop branch appears only with `window.fernDesktop`; `safeNext` accepts `/desktop/confirm?...` and the `next` survives a failed password attempt and an email-verification round trip.
- **Rust:** unit tests for the navigation policy (sentinels intercepted, including `/desktop/open` with good, malformed and non-http(s) nested URLs; configured origin and the Turnstile origin allowed; every other URL cancelled; popups denied) and the deep-link parser (valid, wrong scheme, wrong host, extra parameters, bad lengths, no matching flow, duplicate), flow cancellation (a password login and a sign-out each happening while the exchange response is delayed must install nothing), a stale link on cold start, and the navigation policy driven with the same URL as an iframe load and as a link click in a packaged build (both cancelled unless allowlisted), plus real Windows child frames and the Turnstile frame never receiving a token, the token rotating on reload and not on a cancelled sentinel, desktop buttons staying inactive until `ready`, an iframe requesting each sentinel (and a sentinel request with a missing, wrong or stale token) cancelled with no browser opened and no flow started, a direct signed-out request to `/desktop/open` and `/desktop/start-google` with the proxy active redirecting to `/` or loading inertly rather than to `/auth`, a real external link, a Terms/Privacy link and a `target="_blank"` link clicked in the packaged Mac app, each opening the default browser, and a check that no code calls `window.open` directly.
- **CI:** the workflow builds both bundles on every change to it.
- **Manual on a Mac:** launch from the packaged app online; first launch with no network, then Retry; email sign-in; Google sign-in with the app already running and from a cold start; an expired link; an intercepted link replayed; Calendar connect, including with the browser signed in as another account; an external link opens in the default browser; a `javascript:` or `file:` link does nothing; window position remembered; offline cached behavior of `public/sw.js`; sign out.
- **Windows** is "built, not verified" until someone runs it on a Windows machine, including cold-start deep links and second-launch forwarding.

## Open risks, to check early in the build

- Does Cloudflare Turnstile's iframe load under the navigation policy in WKWebView and WebView2?
- Does the editor (BlockNote), animation (framer-motion) and Mantine/Base UI render the same as in Chrome in both webviews? Manual pass through every main screen on Mac first.
- Does `sw.js` register in WKWebView, and does it fail quietly if not?
- Do session cookies persist across restarts in both webviews?
- Does Tauri's cookie API install the exchanged session cookie reliably on both macOS and Windows, with the right host, path and security flags, before `/today` loads? If not, this design has to be revisited before building further.
- Windows: how `fern://` arrives when the app is not running, and that single-instance forwards it.

## Left to the builder

- File layout inside `src-tauri/`, Tauri plugin choices, Rust structure.
- How the single-use code is stored (new table or verification rows), within the properties in section 5.
- Exact look of `/download`, `/desktop/confirm` and `/desktop/calendar`, within the landing page's existing look.
- Icon source and generation.
- The injected initialization script must be valid standalone JavaScript (wrap the early return in a function or use a positive guard), and mounted React components must be told when `ready` changes and also read its current value on mount, so either load order works.

## Calls made by the author, not the owner

Check these while reading:

1. Desktop version numbering separate from the website's, starting at 0.1.0.
2. `desktop-v*` tags only; no rolling release; the website resolves the newest complete release through small redirect routes.
3. Windows x64 only; Mac universal; `.dmg` for macOS unless it proves unreliable in CI.
4. 60-second code life, 5-minute flow life in memory only; a restart cancels a pending sign-in.
5. No JavaScript bridge; the desktop flag is a data-only global injected by the shell.
6. Calendar connect runs in the browser with an account-match check, and the app refreshes on focus.
7. Emailed verification and reset links finish in the browser; the person signs in to the app afterwards.
8. No auto-update, no download counter.
