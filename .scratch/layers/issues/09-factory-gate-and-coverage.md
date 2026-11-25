# 09: `factory gate` and coverage

**What to build:** `factory gate` runs the project's `check`, then compares the pack's `criteria` with the run contract's `covered` and fails on any criterion without a test. Chores gets its `covered` command, using the stack's convention for naming a criterion in a test, and its CI runs the gate.

**Blocked by:** 02 (Run contract rules), 05 (The CI gate).

**Status:** ready-for-agent

- [ ] `gate` fails when `check` fails, with its output
- [ ] `gate` fails when a criterion of the branch's spec is missing from `covered`, listing the IDs
- [ ] No factory code parses specs or tests
- [ ] Chores' CI runs `gate`, so a PR whose criteria lack tests can't merge (A3)
