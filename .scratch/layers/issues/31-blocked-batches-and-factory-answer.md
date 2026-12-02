# 31: Blocked batches and `factory answer`

**What to build:** Run headless, `build` never waits for an answer: a question from the pack's implement ends it with the question, and the batch becomes blocked, its container gone. The run's other batches go on. `factory answer <batch>` resumes it in a fresh container from its journal and the answer. See spec decision 26.

**Blocked by:** 30 (The run).

**Status:** resolved

- [x] A question from the pack's implement blocks only its batch, and the run reports the question (A18)
- [x] After `factory answer`, the batch goes on from where it stopped and reaches a PR
- [x] Interactive `build` still asks the person, as before

## Comments

- 2026-12-01: Built on 30's run (`src/run.js`, `test/run.test.js`, `bin/factory.js`, `skills/build/SKILL.md`, README). A headless `build` that needs the person stops, leaves its work, and ends with a last line `question: <the question>` (the build prompt and the build skill say so; interactive `build` still puts the implement role's questions to the person, unchanged). A session result with that line and no PR blocks its batch: `state.json` gets `stage: blocked`, `question`, and `stopped` (the stage it was in); its container has exited (`--rm`), the run reports the question with `factory answer <run>/<place> "<your answer>"`, and the other batches go on (the run exits 1). `factory answer <run>/<place> [<answer>…]` (or a bare place for the latest run; without an answer it shows the question and asks on the terminal) refuses a batch with no question waiting, checks the same preconditions as the run, then runs a fresh container on the batch's existing clone (no new clone, so its branch and work are as left) with a resume prompt naming the stage it stopped in, its cycle, its journal's path, the question and the answer. The journal gets `answered`; the session's transcript is `answer-<n>.jsonl`; cycles and findings carry on. The run's setup (preconditions, devcontainer build, cache volume) moved into `prepare`, shared by both commands.
- 2026-12-01: Left for a human, since the sandbox has no container runtime, GitHub or agent: A18 for real, a batch of the example project whose implement asks a question, answered with `factory answer`, reaching a PR. Worth confirming in that trial that Claude Code ends the session with the `question:` line as its final result rather than waiting, and that the resumed session picks up the stopped stage without redoing finished ones.
- 2026-12-01 (review fixes, branch `review-fixes`): `factory answer` on a batch blocked by a babysit pass no longer marks it done before the pass runs: it stays blocked on its question until the pass with the answer settles it, so a failing pass leaves it blocked (and answerable again) and the command exits 1.
