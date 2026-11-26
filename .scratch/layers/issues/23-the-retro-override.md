# 23: The `retro` override

**What to build:** Running `retro` runs the override, which calls `upstream-retro` and routes each finding to its part: the project's standards, checks or scripts; the pack template; or, for the pack, the factory or the backbone, a GitHub issue on this repo labelled `needs-triage` (see `CONTRIBUTING.md`).

**Blocked by:** 07 (Pinned skills in the example project), 09 (The skill lint).

**Status:** ready-for-agent

- [ ] Every finding names its part and where it goes (A9)
- [ ] A finding for the pack, the factory or the backbone opens a `needs-triage` issue on this repo with the project, the evidence, the part and a proposed change
- [ ] Where the agent can't open an issue, it prints the issue ready to paste
- [ ] "Run retro" invokes the override in each supported agent
- [ ] It passes the skill lint
