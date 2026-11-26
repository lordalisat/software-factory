# 15: Session hooks per agent

**What to build:** Opening a session on a factory project runs the doctor in each agent that has session hooks, through each agent's adapter, once the person trusts the hook where the agent requires it.

**Blocked by:** 06 (Pinned skills in Chores).

**Status:** ready-for-agent

- [ ] Claude Code, Codex, OpenCode and Pi each run `factory doctor` at session start in Chores
- [ ] A failing doctor shows its lines at the start of the session and doesn't block it
- [ ] The hooks are agent adapters; the skill lint doesn't flag them
