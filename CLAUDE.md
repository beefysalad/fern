# Working in Fern

## Changelog

The public changelog (`/changelog`) is written by hand in `src/components/fern/landing/changelog.tsx`. Nothing generates it, so it only stays current if each change adds its own entry.

When a change that people can see ships (a feature, a visible fix, a new or redesigned page, a release), add an entry in the same PR:

- Put it at the top of `LOG`, newest first. Use today's date. Two entries on one day is fine.
- Give it a short, plain title and 2 to 6 points. Write to the person using Fern ("Press Ctrl+S to save the page"), not to developers. No commit-speak, file names or internal terms.
- Say what changed for them, and be accurate: if something is limited (a macOS version, Windows only after a release), say so.
- Leave out things nobody can see: refactors, tests, CSS cleanup, tooling, a bug that never reached users.
- A release (`vX.Y.Z` tag) needs an entry with `version: "X.Y.Z"` that matches `package.json`; the Release workflow fails without it. Do not bump the version unless you are releasing.
- When something on the Roadmap (`NEXT` in the same file) ships, remove it from there.

See also `AGENTS.md` for the Next.js notes.
