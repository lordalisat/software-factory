# 03: Accepted exceptions, and the example project

**What to build:** A project can list accepted exceptions in its manifest, each with a reason, and the doctor skips those rules. The list can only shrink: adding an exception compared with the default branch fails the doctor. `example/` becomes a small project inside this repo, with a manifest written by hand, a run contract (`./check`, `./serve`, `./seed`) and a page with a UI. Later tickets build and test against it. This repo's own check runs the doctor on it.

**Blocked by:** 02 (Run contract rules).

**Status:** resolved

- [x] An exception without a reason fails the doctor
- [x] A rule listed as an exception reports as excused, not as passed
- [x] Adding an exception compared with the default branch fails the doctor; removing one passes (A14)
- [x] `example/` has a manifest and working run contract commands, and `factory doctor` passes on it
- [x] This repo's `./check` fails when the doctor fails on `example/`

## Comments

- 2026-11-26: Implemented on branch `accepted-exceptions`. Exceptions live under `exceptions:` as `{ rule, reason }`. The doctor compares with `origin/HEAD` (else `origin/main` or `origin/master`); with no such ref there's nothing to compare, so this repo's CI now checks out with `fetch-depth: 0`, and ticket 04's workflow template must fetch the default branch too. `accepted exceptions` can't excuse itself. Not verified locally: `example/serve`, because the sandbox blocks listening on a port.
- 2026-11-27: Merged in PR #7.
