# Briefings redesign: plan

> Execute with superpowers:executing-plans, inline, TDD.

**Spec:** docs/superpowers/specs/2026-12-09-briefings-redesign-design.md

## Global Constraints
- No new dependency, no schema or server change. Everything Claude wrote renders as plain text (links only via `safeLink`). 44px touch targets on phone. Respect reduced motion for the sheet animation.

## Review Focus
- A briefing with no "needs" section; all items handled; a tasked item; a very long item text; empty and error states unchanged; opening the sheet from the empty state; Escape and scrim close the sheet and focus returns to New.

### Task 1: lib helpers
Files: `src/lib/fern/briefing-page.ts` (+test), `src/lib/fern/briefing-ask.ts` (+test).
- `needsSummary(b: BriefingView): { left: number; total: number; text: string }`: left = items in `needs` sections not in `handledItems` or `taskedItems`; text "n items need you" / "1 item needs you" / "All handled" (total > 0) / "Nothing needs you" (total 0).
- `sinkDealtWith<T extends { id: string }>(items: T[], dealt: ReadonlySet<string>): T[]`: stable; open first, dealt after.
- `ASK_TABS`: `{ id: "daily" | "weekly" | "schedule"; label; text; hint }[]`.
### Task 2: page component + sheet
`src/components/fern/app/briefings.tsx`: header, filter, New sheet (`AskSheet`, `AskBody`), card and slim rows, item with circle and plus, folds, footer.
### Task 3: CSS
`src/app/fern.css`: replace the "Briefings page" block with a mobile-first one.
### Task 4: verify
tsc, eslint, `vitest run --dir src`, then the page in Chrome at desktop width and a phone-width check if the browser can resize.
