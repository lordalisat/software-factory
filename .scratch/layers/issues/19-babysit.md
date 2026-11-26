# 19: `babysit`

**What to build:** An owned factory skill that watches one PR until it's merged, closed, or idle for a set time. It fixes CI failures and review comments asking for a concrete change, reruns the before-PR checkpoint and updates the evidence after each fix, and replies to each comment it handles. It asks before acting on comments about the design or spec, ones it disagrees with, or scope. It loops where the agent can, and otherwise makes one pass per run.

**Blocked by:** 18 (`open-pr`).

**Status:** ready-for-agent

- [ ] A failing CI run on its PR gets fixed and pushed, with the evidence updated (A16)
- [ ] A comment asking for a concrete change gets the change and a reply saying what changed
- [ ] A comment questioning the design makes it ask the person instead of acting
- [ ] It never merges, force-pushes, resolves someone else's thread or dismisses a review
- [ ] It stops and reports on merge, close or idle
