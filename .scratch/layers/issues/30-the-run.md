# 30: The run: plan, approval and parallel batches

**What to build:** `factory run` asks the pack's next batch role until it has the run's plan, a list of batches, and the person approves it once. The batches then run without asking, two at a time by default (`--parallel N`), each as in ticket 29. Run state lives under `.factory/runs/<run>/`, gitignored: per batch, its place in the plan, stage, cycle, before-PR findings per commit, and an append-only journal. A batch whose before-PR checkpoint isn't clean after five cycles is blocked, not tried again; a failed checkpoint's findings are the next cycle's input. See spec decisions 23 and 25.

**Blocked by:** 16 (`batch`), 29 (One batch in a container).

**Status:** resolved

- [ ] An approved list of two batches builds in two containers at once and opens a PR for each, without the person (A17)
- [x] Nothing starts before the person approves the plan
- [x] Each batch's stage and cycle can be read from the run folder while it runs
- [x] A batch that stays unclean for five cycles ends blocked, and the others go on

## Comments

- 2026-12-01: Built on 29's `factory run` (`src/run.js`, `test/run.test.js`, README, CLI usage). `factory run <spec-path> [--parallel N]` asks the pack's next-batch role (named by `factory roles`), each time headless in a fresh container on a shared clone at `<run>/plan/code`, for the batch after those already planned (counted as resolved), until it returns `batch: none` (capped at 20, and stopping if it proposes a planned ticket again). It prints the plan and asks the person once (`[y/N]` on the terminal); no batch container starts before a yes, and a no exits 1 with nothing built. `factory run <spec> <item>…` still builds the one handed batch without asking. The batches then build `parallel` at a time (2 by default), each in its own container (`factory-<run>-<n>`) that mounts only its own batch folder, no longer the whole run folder. Run state: `<run>/plan.json`; per batch `state.json` (place, of, spec, items, description, stage, cycle, findings per commit pointing at `code/.factory/before-pr/<commit>.md`, PR URL) and an append-only `journal.jsonl`. The factory derives them from the session's stream-json as it's written: stage is the last `Skill` invoked (`queued`, `building`, then skill names, ending `done`, `blocked` or `failed`), a cycle is each `before-pr: pass|fail recorded for <sha>` tool result. On the fifth unclean cycle the batch is marked blocked and its container stopped (`<runtime> stop`); the others go on, and the run exits 1. A failed cycle's findings feeding the next is `build`'s step 5, unchanged, within the same session. Per-session logs are now `<name>.log` (was `container.log`).
- 2026-12-01: Left for a human, since the sandbox has no container runtime, GitHub or agent: A17 for real, an approved plan of two batches of the example project building in two containers at once to two PRs (the tests prove it with fakes: two containers running concurrently, each ending done with its PR URL). Also to confirm in that trial: that stopping the container on the fifth unclean cycle lands before `build` starts a sixth (`build` itself stops after five, so it's a backstop), and that the stream-json tool results carry `factory before-pr record`'s output as text.
