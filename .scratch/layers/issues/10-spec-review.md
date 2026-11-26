# 10: `spec-review`

**What to build:** An owned backbone skill for the spec-ready checkpoint. Given a spec's path, it judges in a fresh context whether the spec has what's needed to build from: clear, testable acceptance criteria, no open questions, nothing contradicting the glossary or ADRs. It returns pass or fail with findings.

**Blocked by:** 09 (The skill lint).

**Status:** ready-for-agent

- [ ] Given a ready spec, it passes; given one with an open question or an untestable criterion, it fails and names each
- [ ] It takes the spec's path as input and names no pack's paths (A7)
- [ ] It runs in a fresh context, through `factory review` where the agent has no sub-agents
- [ ] It passes the skill lint
