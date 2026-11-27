# 33: Babysit passes in a run

**What to build:** `factory run` polls each of its PRs. On a failing check, a new comment or a branch behind the default branch, it starts one `babysit` pass for that PR in a fresh container. A comment that questions the design, the spec or the scope blocks the PR, answered with `factory answer` as for a batch. See spec decision 27.

**Blocked by:** 19 (`babysit`), 31 (Blocked batches and `factory answer`).

**Status:** ready-for-agent

- [ ] A PR that falls behind the default branch gets a pass that merges the default branch in, without force-pushing (A21)
- [ ] A failing check gets a pass that fixes it and updates the evidence
- [ ] A design question on the PR blocks it and is reported, with no change pushed
- [ ] No container runs while none of the run's PRs has a new event
