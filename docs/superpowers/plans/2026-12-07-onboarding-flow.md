# First-run Onboarding Flow Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A one-time, fluidly animated `/welcome` flow (name, card, coming-from, use-for) that personalises the dashboard accent colour, modelled on the Capacities onboarding minus its account step.

**Architecture:** New nullable/optional columns on `Preference`. A pure validation + CSS module (`src/lib/fern/onboarding.ts`) feeds a server function (`src/server/onboarding.ts`) and a server action. The `(app)` layout `Guard` redirects users with no `onboardedAt` to `/welcome`. The flow is a client component driven by a pure reducer, animated with `framer-motion`. The accent is injected as a `<style>` scoped to `#app` only.

**Tech Stack:** Next.js 16 (App Router, `cacheComponents`, `proxy.ts`), Prisma 7, Postgres, Vitest, Zod, framer-motion 15.

**Spec:** `docs/superpowers/specs/2026-12-07-onboarding-flow-design.md`

## Global Constraints

- `AGENTS.md`: this Next.js has breaking changes. Read the relevant guide in `node_modules/next/dist/docs/` before writing routes, `proxy`, server actions or redirects.
- Keep Prisma, `@prisma/client`, `@prisma/adapter-pg` on 7.10.1. Do not run `npm install prisma@latest`.
- Accent override applies inside `#app` only. Landing, `/auth`, `/about`, the logo mark and the favicon stay violet (`#7a2fc2` light, `#b58af0` dark).
- Default accent key is `violet` and means "no override emitted".
- Easing everywhere: `cubic-bezier(.2,.7,.2,1)`. Honour `prefers-reduced-motion` (no slide, opacity only).
- No client component imports Prisma. Client input is validated server-side with an allowlist; never spread into a Prisma call.
- Commits: a repo hook may reject tool attribution trailers. Check `.git/hooks` and `git log -3 --format=%B` before the first commit, and follow whichever form the repo accepts.

## Review Focus

- Whitespace-only or 81+ char name: rejected, user stays on step 1 with the message "Tell us what to call you."
- Existing users with a `Preference` row must NOT be forced through onboarding (migration backfills `onboardedAt`).
- User with no `Preference` row: `Guard` falls back to "onboarded" so there is no redirect loop between `/today` and `/welcome`.
- Unknown accent/avatar/useFor key from a crafted request: server rejects, nothing is written.
- Completing twice (double click, two tabs): second call is a harmless no-op that keeps the first `onboardedAt`.
- Visiting `/welcome` after onboarding redirects to `/today`; signed-out visit redirects to `/auth`.

---

### Task 1: Data model and server logic

**Files:**
- Modify: `prisma/schema.prisma` (model `Preference`)
- Create: `prisma/migrations/<timestamp>_onboarding/migration.sql` (via `npm run db:migrate -- --name onboarding`)
- Create: `src/lib/fern/onboarding.ts`
- Create: `src/server/onboarding.ts`
- Modify: `src/server/preferences.ts` (`Preferences` type + `getPreferences`)
- Test: `src/lib/fern/onboarding.test.ts`, `src/server/onboarding.test.ts`; update `src/server/preferences.test.ts`

**Interfaces:**
- Produces, in `src/lib/fern/onboarding.ts`:
  - `ACCENT_KEYS = ["violet","indigo","teal","rose","amber","slate"] as const`, `type AccentKey`
  - `AVATAR_KEYS = ["leaf","book","sun","moon","flame","spark"] as const`, `type AvatarKey`
  - `COMING_FROM = ["fresh","other"] as const`, `type ComingFrom`
  - `USE_FOR = ["work","personal","health","home"] as const`, `type UseFor`
  - `type OnboardingInput = { name: string; accent: AccentKey; avatar: AvatarKey; comingFrom: ComingFrom | null; useFor: UseFor[] }`
  - `parseOnboarding(raw: unknown): OnboardingInput` (zod; trims name, 1-80 chars, `useFor` deduped, throws on invalid)
  - `accentCss(key: AccentKey): string` (returns `""` for `violet`; otherwise CSS text overriding `--accent`, `--accent-soft`, `--accent-ink` on `#app` for light, `:root[data-theme="dark"] #app`, and `@media (prefers-color-scheme:dark){:root:not([data-theme="light"]) #app{...}}`, and re-pinning `#app .logo-mark` to violet)
- Produces, in `src/server/onboarding.ts`: `completeOnboarding(userId: string, input: OnboardingInput): Promise<void>`
- Produces: `Preferences` gains `accent: AccentKey`, `avatar: AvatarKey`, `onboardedAt: Date | null`.

- [ ] **Step 1: Failing tests for `parseOnboarding` and `accentCss`** in `src/lib/fern/onboarding.test.ts`: `"  Patrick "` parses to `"Patrick"`; `""`, `"   "`, an 81-char name, `accent:"neon"`, `useFor:["gym"]` each throw; duplicate `useFor` collapses; `accentCss("violet")` is `""`; `accentCss("teal")` contains `#app`, `--accent:` and `data-theme="dark"`; every key in `ACCENT_KEYS` returns a string containing no `</style` text.
- [ ] **Step 2: Run** `npx vitest run src/lib/fern/onboarding.test.ts`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement `src/lib/fern/onboarding.ts`.** Palette (light/dark accent, soft, ink): violet #7a2fc2/#b58af0; indigo #3b5bdb/#8ea2ff; teal #0f7b6c/#4dbfa9; rose #c2255c/#f783ac; amber #b7791f/#e0a94a; slate #475569/#94a3b8. Soft = 12% (light) / 22% (dark) mix of the accent over `--bg`, expressed with `color-mix(in srgb, <accent> 12%, var(--bg))`. Ink is `#ffffff` light, `#14101a` dark.
- [ ] **Step 4: Schema + migration.** Add to `Preference`: `onboardedAt DateTime? @db.Timestamptz(3)`, `accent String @default("violet")`, `avatar String @default("leaf")`, `comingFrom String?`, `useFor String[] @default([])`. Run `npm run db:migrate -- --name onboarding`, then edit the generated SQL to append `UPDATE "Preference" SET "onboardedAt" = now() WHERE "onboardedAt" IS NULL;` so existing users are skipped. Run `npm run db:generate`.
- [ ] **Step 5: Failing tests** in `src/server/onboarding.test.ts` (same mocking pattern as `preferences.test.ts`): `completeOnboarding` sets `user.name`, the four preference fields and `onboardedAt`; a second call keeps the first `onboardedAt` but still accepts changed fields; only the given user is touched; a user with no preference row rejects. Extend the `getPreferences` expectation in `preferences.test.ts` with `accent:"violet"`, `avatar:"leaf"`, `onboardedAt:null`.
- [ ] **Step 6: Implement** `completeOnboarding` as one `db.$transaction`: `user.update({name})` and `preference.update` (set `onboardedAt` only when currently null, via a read-then-update inside the transaction). Extend `getPreferences`/`Preferences`.
- [ ] **Step 7: Run** `npm test`. Expected: all PASS.
- [ ] **Step 8: Commit** `feat(onboarding): preference columns and server logic`.

### Task 2: Server action, guard redirect, proxy, accent injection

**Files:**
- Create: `src/app/actions/onboarding.ts`
- Modify: `src/app/(app)/layout.tsx` (Guard + fallback prefs), `src/proxy.ts` (matcher), `src/app/actions/account-preferences.ts` only if its return type needs the new fields
- Create: `src/components/fern/accent-style.tsx`
- Create: `src/app/welcome/page.tsx`, `src/app/welcome/layout.tsx`

**Interfaces:**
- Consumes: `parseOnboarding`, `completeOnboarding`, `accentCss`, `Preferences`.
- Produces: `finishOnboarding(raw: unknown): Promise<void>` server action (`requireUser()` first, then `parseOnboarding`, then `completeOnboarding`); `AccentStyle({ accent }: { accent: AccentKey })` server component rendering `<style>` with `accentCss`; the `/welcome` page rendering `<OnboardingFlow initialName={user.name} />` (component from Task 3).

- [ ] **Step 1:** Read `node_modules/next/dist/docs` pages for `redirect` and `proxy` before editing.
- [ ] **Step 2: Implement** `finishOnboarding`. In `Guard`: after loading prefs, `if (!prefs.onboardedAt) redirect("/welcome")`; the `.catch` fallback gains `accent:"violet" as const, avatar:"leaf" as const, onboardedAt: new Date()` so a missing row never loops. Render `<AccentStyle accent={prefs.accent} />` inside the fragment.
- [ ] **Step 3: `/welcome` page:** `requireUser()`, load prefs, `redirect("/today")` if `onboardedAt`, else render the flow. Layout is a bare full-screen container (no `AppShell`). Add `"/welcome/:path*"` to the `proxy.ts` matcher.
- [ ] **Step 4: Verify** `npx tsc --noEmit` and `npm run lint` pass (flow component can be a stub returning `null` until Task 3).
- [ ] **Step 5: Commit** `feat(onboarding): action, guard redirect and scoped accent`.

### Task 3: Flow state, motion and UI

**Files:**
- Create: `src/components/fern/onboarding/flow-state.ts`, `motion.ts`, `flow.tsx`, `steps.tsx`, `profile card.tsx`, `shell-preview.tsx`
- Modify: `src/app/fern.css` (append an `ONBOARDING` section)
- Test: `src/components/fern/onboarding/flow-state.test.ts`

**Interfaces:**
- Produces, in `flow-state.ts`: `type StepId = "welcome"|"name"|"card"|"coming"|"world"`; `STEPS: StepId[]`; `type FlowState = { step: StepId; dir: 1|-1; draft: OnboardingInput; error: string|null }`; `initialState(name: string): FlowState`; `flowReducer(state, action): FlowState` with actions `{type:"set", patch: Partial<OnboardingInput>}`, `{type:"next"}`, `{type:"back"}`, `{type:"skip"}`. `next` on `name` with a blank name sets `error:"Tell us what to call you."` and does not advance; `skip` on `coming` advances with `comingFrom:null`; `back` on the first step is a no-op.
- Produces, in `motion.ts`: `EASE = [0.2, 0.7, 0.2, 1] as const`; `stepVariants(reduced: boolean)` returning `initial/animate/exit` keyed by `dir` (24px x-slide + opacity, 0.45s; opacity only when reduced).
- Produces: `OnboardingFlow({ initialName }: { initialName: string })`.

- [ ] **Step 1: Failing reducer tests** for: blank name blocks `next` with the error; valid name advances name→profile card→coming→world; `back` returns and sets `dir:-1`; `skip` on coming sets `comingFrom:null`; `set` clears `error`; `back` on `name` is a no-op.
- [ ] **Step 2: Run** `npx vitest run src/components/fern/onboarding`. Expected: FAIL. Then implement `flow-state.ts` and re-run: PASS.
- [ ] **Step 3: Build the UI** with `framer-motion`: a centred card (max 880px) over a `shell-preview` sidebar whose items (Today, Inbox, Tasks, Calendar, Habits, Money, then the chosen lists) fade/slide in via staggered `motion.div` as the step index grows; `AnimatePresence mode="wait" custom={dir}` around the step body; top progress bar animating `scaleX` over 0.5s; buttons use `whileTap={{scale:.97}}`; the profile card previews name, avatar glyph and accent live with a 0.4s colour transition and a subtle tilt on pointer move (disabled when reduced motion). Final step calls `finishOnboarding(draft)` in `useTransition`, then the card fades/scales out and `router.replace("/today")`. Show an inline error and keep the card if the action throws. Use existing `Icon` glyphs for avatars where they exist (`sun`, `moon`, `flame`, `spark`) plus the Fern leaf mark and `tasks` book stand-in.
- [ ] **Step 4: Styles** under the existing tokens (`--bg`, `--line`, `--accent`, `--shadow-lg`); onboarding itself uses the user's draft accent via an inline CSS variable on the card only, so the rest of the page and the logo stay violet.
- [ ] **Step 5: Run** `npm test && npm run lint && npx tsc --noEmit`. Expected: all pass.
- [ ] **Step 6: Commit** `feat(onboarding): animated first-run flow`.

### Task 4: End-to-end check

- [ ] **Step 1:** `npm run dev`, then in Chrome: sign up a new user, confirm redirect to `/welcome`; walk all five steps with name `patrick`, pick a non-violet accent; confirm landing on `/today` with the accent applied, the sidebar logo mark still violet, and `/`, `/auth`, `/about` still violet in a signed-out window.
- [ ] **Step 2:** Reload `/welcome` after finishing: redirects to `/today`. Use an existing seeded user: goes straight to `/today`.
- [ ] **Step 3:** Toggle dark and system themes on `/today`: the accent follows. Enable "reduce motion" in OS/devtools: steps cross-fade without sliding.
- [ ] **Step 4:** `npm run build`. Expected: succeeds. Commit any fixes.
