# 03: Accepted exceptions, proven on Chores

**What to build:** A project can list accepted exceptions in its manifest, each with a reason, and the doctor skips those rules. The list can only shrink: adding an exception compared with the default branch fails the doctor. Chores gets its manifest, written by hand, and the doctor passes on it.

**Blocked by:** 02 (Run contract rules).

**Status:** ready-for-agent

- [ ] An exception without a reason fails the doctor
- [ ] A rule listed as an exception reports as excused, not as passed
- [ ] Adding an exception compared with the default branch fails the doctor; removing one passes (A14)
- [ ] Chores has a manifest, and `factory doctor` passes on it
