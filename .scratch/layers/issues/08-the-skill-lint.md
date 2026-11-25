# 08: The skill lint

**What to build:** The factory's own check includes a lint that fails an owned skill naming one agent's tools, environment variables or folders outside the agent adapters, and only warns when an upstream skill does.

**Blocked by:** 01 (CLI skeleton and manifest validation).

**Status:** ready-for-agent

- [ ] An owned skill naming an agent-specific tool, environment variable or folder fails the factory's check, with the line and a neutral wording (A11)
- [ ] The same in an upstream skill warns and doesn't fail
- [ ] Agent adapters are exempt
