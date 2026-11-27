# 32: Paused runs

**What to build:** When an agent session hits its usage limit, its batch becomes paused, not failed. `factory run` starts nothing new and says when the limit resets. `factory run --resume` continues each paused batch from its journal in a fresh container. A pause doesn't count as a cycle. See spec decision 26.

**Blocked by:** 30 (The run).

**Status:** ready-for-agent

- [ ] A usage limit pauses the run's batches and reports when it resets
- [ ] `factory run --resume` continues them without redoing finished stages (A20)
- [ ] A paused batch's cycle count doesn't change
