# 11: The `code-review` override

**What to build:** Running `code-review` in a factory project runs the factory's override, which finds the branch's spec through the pack binding and calls `upstream-code-review` with it, in every supported agent. See ADR 0001.

**Blocked by:** 06 (Pinned skills in Chores), 08 (The skill lint).

**Status:** ready-for-agent

- [ ] "Run code-review" invokes the override, which calls `upstream-code-review`, in Claude Code, Codex, OpenCode and Pi (A13)
- [ ] The Spec axis reviews against the spec the pack binding points at, with no pack's paths in the skill
- [ ] It passes the skill lint
