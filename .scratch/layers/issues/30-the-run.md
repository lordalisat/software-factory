# 30: The run: plan, approval and parallel batches

**What to build:** `factory run` asks the pack's next batch role until it has the run's plan, a list of batches, and the person approves it once. The batches then run without asking, two at a time by default (`--parallel N`), each as in ticket 29. Run state lives under `.factory/runs/<run>/`, gitignored: per batch, its place in the plan, stage, cycle, before-PR findings per commit, and an append-only journal. A batch whose before-PR checkpoint isn't clean after five cycles is blocked, not tried again; a failed checkpoint's findings are the next cycle's input. See spec decisions 23 and 25.

**Blocked by:** 16 (`batch`), 29 (One batch in a container).

**Status:** ready-for-agent

- [ ] An approved list of two batches builds in two containers at once and opens a PR for each, without the person (A17)
- [ ] Nothing starts before the person approves the plan
- [ ] Each batch's stage and cycle can be read from the run folder while it runs
- [ ] A batch that stays unclean for five cycles ends blocked, and the others go on
