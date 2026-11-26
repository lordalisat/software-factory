# 23: The `retro` override

**What to build:** Running `retro` runs the override, which calls `upstream-retro` and routes each finding to its part: the project's standards, checks or scripts; the pack template; or the factory or backbone in this repo, as a PR.

**Blocked by:** 07 (Pinned skills in the example project), 09 (The skill lint).

**Status:** ready-for-agent

- [ ] Every finding names its part and where it goes (A9)
- [ ] "Run retro" invokes the override in each supported agent
- [ ] It passes the skill lint
