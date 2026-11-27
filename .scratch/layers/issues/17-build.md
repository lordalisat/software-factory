# 17: `build`

**What to build:** `build`, an owned factory skill, takes a batch through the checkpoints. It asks the pack's next batch role and goes on once the person agrees, or takes a batch it's handed. It runs the pack's spec check, if any, then spec ready, and refuses while the spec isn't ready. It calls the pack's implement role, passing its questions to the person. After building, it runs the before-PR checkpoint (the check, `code-review`, `experience-review` when the diff touches a UI, `security-review`), fixes the findings, and runs it again until clean. It records the results against the commit they ran on, calls the pack's close role, then `open-pr`. It refuses while a skill it uses is shadowed. It reads the roles from the pinned release's pack template, never a pack's paths.

**Blocked by:** 08 (The shadowing rule), 10 (`spec-review`), 11 (`security-review`), 12 (The `code-review` override), 13 (`experience-review` and `clean-up`), 14 (`factory review`), 16 (`batch`).

**Status:** ready-for-agent

- [ ] A spec `spec-review` fails stops `build` before any code, saying what's missing (A6)
- [ ] A batch ends with before-PR results recorded for its head commit
- [ ] The reviews run in fresh contexts, through `factory review` where the agent has no sub-agents (A12)
- [ ] A shadowed skill it uses stops it, naming the skill and folder (A4)
- [ ] It never starts a batch the person hasn't agreed to
- [ ] With the Pocock pack it calls `batch`, `implement` and close, and names no Pocock skill or path in its own text

## Comments

- 2026-11-26: Re-cut after ADR 0005. Was `implement` with its checkpoints. The factory no longer overrides Pocock's `implement`; `build` calls it as the pack's implement role.
- 2026-11-27: File renamed from `17-implement-with-checkpoints.md` to match its title. Headless `build` (a question ends it, rather than waiting) is ticket 31.
- 2026-11-27: Built `skills/build/SKILL.md` (factory-owned; locked like the other `skills/*`, whose lock part is still `backbone`), `factory roles` (the roles from the pinned release's template of the manifest's pack) and `factory before-pr record | show | carry` (`src/before-pr.js`). Decision: before-PR results live in `.factory/before-pr/<commit>.md` at the repo's root, one file per commit the checkpoint ran on, failed cycles included; `.factory/` ignores itself with its own `.gitignore`, so no project needs an ignore line. Close commits after the checkpoint, so `carry` moves the passing results to close's commit only when that commit changes nothing but the files close changed. Neither command is in decision 15's list, like `factory shadowed`. Left for the user: the criteria are covered by tests on the skill's text and the CLI; nothing ran `build` end to end with an agent (the release trial, ticket 24).
