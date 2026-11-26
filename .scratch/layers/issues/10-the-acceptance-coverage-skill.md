# 10: The `acceptance-coverage` skill

**What to build:** Given the criterion IDs the gate reports as missing, an agent writes the missing tests or tags existing ones with the stack's convention, and runs the gate again until it passes.

**Blocked by:** 08 (The skill lint), 09 (`factory gate` and coverage).

**Status:** ready-for-agent

- [ ] Starting from a gate failure in Chores, the skill ends with the gate passing
- [ ] It takes the test convention from the project, not from the skill
- [ ] It passes the skill lint
