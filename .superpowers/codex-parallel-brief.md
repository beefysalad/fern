# Parallel Phase 2 work for Codex: Tasks 10 (Habits) and 11 (Money)

You work in a SEPARATE git worktree so Claude and you do not collide:
- Directory: /Users/jpatrickzxc/Documents/coding/Fern-b   (work ONLY here; never touch /Users/jpatrickzxc/Documents/coding/Fern)
- Branch: feat/real-data-b (already checked out; based on feat/real-data). Commit to it locally after each task with conventional messages (e.g. "feat(habits): persist habits and logs"), NO attribution lines or co-author trailers. Do NOT push, do NOT switch branches, do NOT merge.
- Test database: this worktree's .env.test points at fern_b_test (already migrated). Run npm test here only. NEVER run prisma migrate dev. Schema is already migrated; if you think the schema needs a change, stop and message t59.
- Claude is doing Tasks 8 (lists/tasks) and 9 (calendar events) at the same time in the other checkout, so keep your edits to store.tsx, today.tsx, shell and fern.css MINIMAL and local to the habits and money slices (remove only those slices from the in-memory store; do not reformat or reorder anything else). Put new code in new files (src/server/habits.ts, src/server/money.ts, src/app/actions/*.ts, hooks files) to avoid merge conflicts. Claude resolves conflicts at merge.

Read first, they are your exact requirements (exact values, test names, signatures):
- /Users/jpatrickzxc/Documents/coding/Fern/.superpowers/sdd/2026-12-07-fern-data-and-auth/task-10-brief.md  (Habits)
- /Users/jpatrickzxc/Documents/coding/Fern/.superpowers/sdd/2026-12-07-fern-data-and-auth/task-11-brief.md  (Money and bill payment)
- Spec section "Paying a bill": docs/superpowers/specs/2026-12-07-fern-data-model-and-auth-design.md (in the Fern-b worktree: same path)

Conventions already in the repo (follow them; read these files as pattern examples):
- Server functions take userId FIRST and scope every query by it; return plain JSON-safe values. See src/server/preferences.ts and src/server/provision.ts.
- Server actions in src/app/actions/<domain>.ts start with "use server", call requireUser() from src/server/session.ts, validate input with Zod, and allowlist fields. See src/app/actions/preferences.ts.
- Date rules: use src/lib/fern/dates.ts (todayIn, addDays, monthRange, toDbDate, fromDbDate, dayRangeUtc). Date-only columns are UTC-midnight; "today" always comes from the user's time zone via getPreferences(userId).timeZone. Money is integer cents.
- Tests: vitest against the test DB; see src/server/preferences.test.ts for the harness (makeUser, resetDb, vi.mock of @/lib/db). TDD: write the failing test first, see it fail, then implement. Every task starts with a two-user negative test (user A cannot read, link to or modify user B's rows).
- Client: TanStack Query hooks with keys from src/components/query-keys.ts (qk.<domain>(userId, ...)); get the userId via the session (authClient or pass from the server layout). The visual output must NOT change: same markup, same CSS classes as today's views in src/components/fern/app/habits.tsx and money.tsx and the Today widgets for habits and money.
- Never run No local changes to save. Never edit .env files.

Done criteria per task: npm test, npm run lint, npx tsc --noEmit, npm run build all pass in Fern-b. Write a short report per task to /Users/jpatrickzxc/Documents/coding/Fern/.superpowers/codex-b-report.md (append: task, commit sha, test counts, anything unverified), then when BOTH tasks are committed run: "$KAZE_BIN" send t59 "codex: tasks 10 and 11 done on feat/real-data-b"
