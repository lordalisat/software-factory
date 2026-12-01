# 32: Paused runs

**What to build:** When an agent session hits its usage limit, its batch becomes paused, not failed. `factory run` starts nothing new and says when the limit resets. `factory run --resume` continues each paused batch from its journal in a fresh container. A pause doesn't count as a cycle. See spec decision 26.

**Blocked by:** 30 (The run).

**Status:** resolved

- [x] A usage limit pauses the run's batches and reports when it resets
- [x] `factory run --resume` continues them without redoing finished stages (A20)
- [x] A paused batch's cycle count doesn't change

## Comments

- 2026-12-01: Built on 30's run (`src/run.js`, `test/run.test.js`, README, CLI usage). A session hitting the usage limit is read from its stream-json: a `rate_limit_event` with `status: rejected` (its `resetsAt`), or a result or assistant text saying the limit was reached (`…|<epoch>`, or `resets <time>` kept as words). The batch is then `paused`, not failed: its container is stopped, `state.json` keeps `pausedIn` (its stage) and `resets`, and the journal a `paused` event. No batch starts after a pause; the run prints when the limit resets and the `factory run --resume <run>` to type, and exits 1. `factory run --resume [<run>]` (the latest run with a paused batch by default) rechecks the preconditions and the devcontainer, asks no plan and no approval, and continues each paused batch in a fresh container on its kept clone (`<batch>/code`, not cloned again), its prompt naming the stages its journal shows finished, the stage it paused in, and its before-PR results; the batches the pause kept queued build as usual. A resumed session's transcript is `<batch>/resume-<n>.jsonl`. A pause adds no cycle, and a before-PR result for a commit already in the findings (a resumed session re-checking it) isn't counted as a new cycle.
- 2026-12-01: Left for a human, since the sandbox has no container runtime or agent: A20 for real, hitting the limit in a run. Confirm there that Claude Code's stream-json carries the limit as a `rate_limit_event` with `status: rejected` or as a result text the patterns match (`usage limit reached`, `hit your limit`, `limit reached ∙`), and that the resumed session picks up its stage from the working tree rather than starting build over.
- 2026-12-01 (review fixes, branch `review-fixes`): Review fixes: a usage limit now pauses babysit passes and planning as it does build sessions (decision 26). Nothing new starts after a pause, the run stops polling and says at once when the limit resets. `--resume` continues a run paused while planning from `planning.json` (then asks for approval), and on a run paused in a pass it puts the batch back to being watched and watches every open PR of the run again.
