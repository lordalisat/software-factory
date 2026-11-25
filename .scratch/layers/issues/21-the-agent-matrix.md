# 21: The agent matrix

**What to build:** Before a factory release, one small change goes from `ship` to a PR in a scratch repo with each supported agent and each pack, scripted as far as the agents allow. The release notes record the result per agent. Run it for the first release.

**Blocked by:** 18 (`factory upgrade` and the scheduled upgrade PR), 19 (The OpenSpec pack, on InnovationRadar).

**Status:** ready-for-agent

- [ ] The trial covers Claude Code, Codex, OpenCode and Pi, with the Pocock pack and OpenSpec (A10)
- [ ] The first release's notes record a result per agent
- [ ] A failing agent blocks the release, or leaves the supported list with a note
