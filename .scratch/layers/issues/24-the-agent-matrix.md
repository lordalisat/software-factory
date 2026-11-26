# 24: The agent matrix

**What to build:** Before a release, one small change goes from `batch` through `implement` and `open-pr` to a PR in a scratch repo with each supported agent, scripted as far as the agents allow. The release notes record the result per agent. Run it for the first release.

**Blocked by:** 19 (`babysit`), 22 (`factory upgrade` and the scheduled upgrade PR).

**Status:** ready-for-agent

- [ ] The trial covers Claude Code, Codex, OpenCode and Pi with the Pocock pack (A10)
- [ ] The first release's notes record a result per agent
- [ ] A failing agent blocks the release, or leaves the supported list with a note
