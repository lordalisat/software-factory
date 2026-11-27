# 31: Blocked batches and `factory answer`

**What to build:** Run headless, `build` never waits for an answer: a question from the pack's implement ends it with the question, and the batch becomes blocked, its container gone. The run's other batches go on. `factory answer <batch>` resumes it in a fresh container from its journal and the answer. See spec decision 26.

**Blocked by:** 30 (The run).

**Status:** ready-for-agent

- [ ] A question from the pack's implement blocks only its batch, and the run reports the question (A18)
- [ ] After `factory answer`, the batch goes on from where it stopped and reaches a PR
- [ ] Interactive `build` still asks the person, as before
