# 03: Accepted exceptions, and the example project

**What to build:** A project can list accepted exceptions in its manifest, each with a reason, and the doctor skips those rules. The list can only shrink: adding an exception compared with the default branch fails the doctor. `example/` becomes a small project inside this repo, with a manifest written by hand, a run contract (`./check`, `./serve`, `./seed`) and a page with a UI. Later tickets build and test against it. This repo's own check runs the doctor on it.

**Blocked by:** 02 (Run contract rules).

**Status:** ready-for-agent

- [ ] An exception without a reason fails the doctor
- [ ] A rule listed as an exception reports as excused, not as passed
- [ ] Adding an exception compared with the default branch fails the doctor; removing one passes (A14)
- [ ] `example/` has a manifest and working run contract commands, and `factory doctor` passes on it
- [ ] This repo's `./check` fails when the doctor fails on `example/`
