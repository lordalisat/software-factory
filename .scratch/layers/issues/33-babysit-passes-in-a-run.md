# 33: Babysit passes in a run

**What to build:** `factory run` polls each of its PRs. On a failing check, a new comment or a branch behind the default branch, it starts one `babysit` pass for that PR in a fresh container. A comment that questions the design, the spec or the scope blocks the PR, answered with `factory answer` as for a batch. See spec decision 27.

**Blocked by:** 19 (`babysit`), 31 (Blocked batches and `factory answer`).

**Status:** resolved

- [x] A PR that falls behind the default branch gets a pass that merges the default branch in, without force-pushing (A21)
- [x] A failing check gets a pass that fixes it and updates the evidence
- [x] A design question on the PR blocks it and is reported, with no change pushed
- [x] No container runs while none of the run's PRs has a new event

## Comments

- 2026-12-01: Built in `src/run.js` (tests in `test/run.test.js`, README). After the batches build, `factory run` (and `--resume`, and `factory answer`) watches each batch that's done with a PR: every five minutes (`wait` is injectable) it polls the PR on the host with `gh` and `GH_TOKEN` set to `FACTORY_GITHUB_TOKEN` (`gh pr view` for state, head and check rollup; the compare API for `behind_by`; the issue comments, review comments and reviews, filtered by jq to those without babysit's `<!-- babysit handled: -->` mark). Each event has a key (`check:<head>:<name>`, `behind:<head>`, `comment/<id>` and so on); keys a pass has seen are kept in `state.json` (`seen`), so a new event starts exactly one pass, `parallel` at once, in a fresh container on the batch's clone (`babysit-<n>.jsonl`). The pass prompt runs `babysit` for one pass, names the events, forbids force-pushing, and says to push nothing and put the question under `asks:` when a comment questions the design, spec or scope. A report whose `asks:` isn't `none` blocks the batch (`stopped: babysit`, `question`), reported with `factory answer`; answering runs a babysit pass with the question and answer, then watches the PR again. Watching ends at merged, closed, idle (no PR activity for 60 minutes and no new event), or when `gh` fails (reported); after ten passes a PR still with events is blocked. Fixing the check, merging the base in and updating the evidence are `babysit`'s own steps (19), which the pass invokes.
- 2026-12-01: Left for a human, since the sandbox has no container runtime, GitHub or agent: A21 for real, a run's PR that falls behind main getting a pass that merges main in without force-pushing; and a real failing check and a design-question comment on a run's PR. Not handled: a pass that hits the agent's usage limit isn't paused (the run just goes on polling); `factory run --resume` only resumes paused builds.
- 2026-12-01 (review fixes, branch `review-fixes`): Review fixes for what this ticket left: a pass hitting the usage limit pauses its batch (`pausedIn: babysit`) and the run; its events join `seen` only once a pass ends, so `--resume` finds them again; no pass starts after any batch pauses.
