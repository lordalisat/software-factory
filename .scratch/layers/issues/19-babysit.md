# 19: `babysit`

**What to build:** An owned factory skill that watches one PR until it's merged, closed, or idle for a set time. It fixes CI failures and review comments asking for a concrete change, reruns the before-PR checkpoint and updates the evidence after each fix, and replies to each comment it handles. It asks before acting on comments about the design or spec, ones it disagrees with, or scope. It loops where the agent can, and otherwise makes one pass per run.

**Blocked by:** 18 (`open-pr`).

**Status:** ready-for-agent

- [ ] A failing CI run on its PR gets fixed and pushed, with the evidence updated (A16)
- [ ] A comment asking for a concrete change gets the change and a reply saying what changed
- [ ] A comment questioning the design makes it ask the person instead of acting
- [ ] It never merges, force-pushes, resolves someone else's thread or dismisses a review
- [ ] It stops and reports on merge, close or idle
- [ ] A branch behind the default branch gets the default branch merged in, with conflicts resolved, never rebased
- [ ] A failing external check (such as SonarQube) or an external reviewer's comment (such as CodeRabbit) is handled like CI and a person's comment
- [ ] Given one PR and no loop, it makes one pass and exits, so `factory run` can start it per event

## Comments

- 2026-11-27: Amended after ADR 0006: `babysit` brings its branch up to date, handles external tools' checks and comments, and runs as short passes in a run.
