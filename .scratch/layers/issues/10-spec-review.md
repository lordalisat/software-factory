# 10: `spec-review`

**What to build:** An owned backbone skill for the spec-ready checkpoint. Given a spec's path, it judges in a fresh context whether the spec has what's needed to build from: clear, testable acceptance criteria, no open questions, nothing contradicting the glossary or ADRs. It returns pass or fail with findings.

**Blocked by:** 09 (The skill lint).

**Status:** ready-for-agent

- [ ] Given a ready spec, it passes; given one with an open question or an untestable criterion, it fails and names each
- [ ] It takes the spec's path as input and names no pack's paths (A7)
- [ ] It runs in a fresh context, through `factory review` where the agent has no sub-agents
- [ ] It passes the skill lint

## Comments

- 2026-11-27: Built as `skills/spec-review/` (`SKILL.md` for the caller, `REVIEW.md` the reviewer's brief); this settles that the backbone's and factory's owned skills live in `skills/<name>/`. Tried by hand in fresh sub-agents on a small fixture project: a ready spec passed, and a spec with a "TBD" question and a "fast and intuitive" criterion failed naming both. The no-sub-agent fallback names `factory review spec-review <spec-path>`, which ticket 14 builds; until then only the sub-agent path runs.
