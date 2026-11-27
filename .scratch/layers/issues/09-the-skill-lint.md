# 09: The skill lint

**What to build:** This repo's own check includes a lint that fails an owned skill naming one agent's tools, environment variables or folders outside the agent adapters, and only warns when an upstream skill does.

**Blocked by:** 01 (CLI skeleton and manifest validation).

**Status:** resolved

- [x] An owned skill naming an agent-specific tool, environment variable or folder fails the check, with the line and a neutral wording (A11)
- [x] The same in an upstream skill warns and doesn't fail
- [x] Agent adapters are exempt

## Comments

- 2026-11-26: Implemented on branch `skill-lint`, stacked on `upstream-pins`: it tells upstream skills from owned ones by `pins.yaml`. It lints `skills/`, `packs/` and `example/.agents/skills/` (none hold skills yet), and exempts `adapters/` folders. Tried on `mattpocock/skills` at the pinned commit: it warns on "call the Skill tool" in 19 places, all real.
- 2026-11-27: Merged in PR #9.
