# 24: The agent matrix

**What to build:** Before a release, one small change goes through `build` and `open-pr` to a PR in a scratch repo with each supported agent, scripted as far as the agents allow. The release notes record the result per agent. Run it for the first release.

**Blocked by:** 19 (`babysit`), 22 (`factory upgrade` and the scheduled upgrade PR).

**Status:** ready-for-agent

- [ ] The trial covers Claude Code, Codex, OpenCode and Pi with the Pocock pack (A10)
- [ ] The first release's notes record a result per agent
- [ ] A failing agent blocks the release, or leaves the supported list with a note

## Comments

- 2026-11-27: The trial covers interactive use in all four agents. Unattended runs are Claude Code only in v1 (ADR 0006, spec decision 23), so `factory run` isn't part of it.
