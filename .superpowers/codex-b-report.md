
## Task 10 — Habits

Commit: `6667352` (`feat(habits): persist habits and logs`) on feat/real-data-b.
All implementation work and test commands ran in Fern-b against fern_b_test.

- Added scoped server functions, validated authenticated server actions, per-user
  query hooks, and account preferences/day hook. Views, Today habit widget, and
  sidebar counts now use persisted habits; original markup/classes are preserved.
- Nine new Postgres tests cover two-user read/write/link isolation, yesterday-based
  streaks, 84 boolean days, best streak beyond 84 days, future/invalid days in the
  saved zone, archive retention, dense reorder, and concurrent toggles/creates.
- `npm test`: 12 files / 98 tests passed. `npm run lint`: passed without warnings.
  `npx tsc --noEmit`: passed. `npm run build`: passed. `git diff --check`: passed.
- Existing FernState compatibility shape retains an always-empty habits array;
  its sample initialization and local habit mutation callbacks were removed.
  This avoids widening shared types/utilities while Claude replaces adjacent slices.
- No schema/env changes, migration, push, merge or branch switch. No interactive
  browser walkthrough performed. Archive/reorder APIs and hooks exist; the current
  UI has no archive/reorder controls, so no new markup was added for them.
