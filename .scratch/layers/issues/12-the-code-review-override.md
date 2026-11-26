# 12: The `code-review` override

**What to build:** Running `code-review` in a project runs the override, which receives the spec's path and calls `upstream-code-review` with it, in every supported agent. Without a spec, it runs the Standards axis only. See ADR 0001.

**Blocked by:** 07 (Pinned skills in the example project), 09 (The skill lint).

**Status:** ready-for-agent

- [ ] "Run code-review" invokes the override, which calls `upstream-code-review`, in Claude Code, Codex, OpenCode and Pi (A13)
- [ ] The Spec axis reviews against the spec it's given; with none, only the Standards axis runs
- [ ] It passes the skill lint
