# 17: `implement` with its checkpoints

**What to build:** `implement` calls spec ready before building and refuses while the spec isn't ready. After building a batch, it runs the before-PR checkpoint (the check, `code-review`, `experience-review` when the diff touches a UI, `security-review`), fixes the findings, and runs it again until clean. It records the results against the commit they ran on. It refuses while a skill it uses is shadowed.

**Blocked by:** 08 (The shadowing rule), 10 (`spec-review`), 11 (`security-review`), 12 (The `code-review` override), 13 (`experience-review` and `clean-up`), 14 (`factory review`), 16 (`batch`).

**Status:** ready-for-agent

- [ ] A spec `spec-review` fails stops `implement` before any code, saying what's missing (A6)
- [ ] A batch ends with before-PR results recorded for its head commit
- [ ] The reviews run in fresh contexts, through `factory review` where the agent has no sub-agents (A12)
- [ ] A shadowed skill it uses stops it, naming the skill and folder (A4)
