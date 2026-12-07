# First-run onboarding flow (design)

Status: approved by the user in chat on 2026-12-07 (short design, small-to-medium change).

## Intent
Give new Fern users a slick, fluid first-run flow modelled on the Capacities onboarding
(name, profile card, where you're coming from, what you'll use it for), minus its final
"Create your account" step. Fern already collects name/email at sign-up.

## Goals
- `/welcome` route shown once, right after the first sign-in, then on to `/today`.
- Steps: 0 welcome ("Welcome to Fern." plus a thank-you for using Fern, Get started button), 1 name (pre-filled from sign-up), 2 card (accent colour + avatar glyph, live card preview),
  3 coming from (fresh / another app / skip), 4 your world (what you'll use Fern for, picks starter lists), 5 hand-off to `/today`.
- Fluid motion with `framer-motion`: slide + fade between steps using the landing page easing
  `cubic-bezier(.2,.7,.2,1)`, progress bar fill, press-scale on buttons, card fades out into the app shell.
- Sidebar items fade in behind the card as steps complete (Capacities-style).
- Shown once: persisted via `Preference.onboardedAt`.

## Non-goals / anti-goals
- No account/email step. No import tooling for other apps (step 3 only records the answer).
- The accent colour must NOT change the landing page, auth page, logo or favicon. Those stay violet.

## Constraints
- Next.js here has breaking changes: read `node_modules/next/dist/docs/` before writing routes.
- `proxy.ts` only does optimistic cookie checks; add `/welcome` to its matcher. Real auth stays in `requireUser()`.
- Server-side redirect lives in the `(app)` layout `Guard`, which already loads preferences.
- Prisma migration required (new columns on `Preference`).

## Approaches considered
1. **Dedicated `/welcome` route + DB flag (chosen).** Clean, deep-linkable, one-time via `onboardedAt`.
2. Modal over `/today`. Simpler routing but fights the dashboard's data loading and makes the "shell fills in" effect awkward.
3. Standalone preview route with no persistence. Rejected by the user.

## Decisions
- Accent override applies on the dashboard only (`#app` scope). Implemented by setting `--accent`,
  `--accent-soft`, `--accent-ink` on `#app` from `Preference.accent`; landing, auth, logo and favicon keep the violet tokens.
- Stored on `Preference`: `onboardedAt DateTime?`, `accent String?` (one of a fixed palette key), `avatar String?` (glyph key),
  `comingFrom String?`, `useFor String[]`.
- Name edits go through the existing auth user update (Better Auth `updateUser`).
- Starter lists: chosen "use for" tags map to the existing list names (Work, Personal, Health, Home); lists already exist per user, so this only reorders/highlights, no new list model.

## Left to the builder
Exact accent palette (6 swatches incl. violet default), glyph set, copy, step timings, and test layout.
