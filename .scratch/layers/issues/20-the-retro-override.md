# 20: The `retro` override

**What to build:** Running `retro` runs the factory's override, which calls `upstream-retro` and routes each finding to its layer: the project's standards, checks or scripts; the pack template; or this repo, as a PR.

**Blocked by:** 06 (Pinned skills in Chores), 08 (The skill lint).

**Status:** ready-for-agent

- [ ] Every finding names its layer and where it goes (A9)
- [ ] "Run retro" invokes the override in each supported agent
- [ ] It passes the skill lint
