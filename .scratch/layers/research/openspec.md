# OpenSpec: how a change is structured and built

Read: Fission-AI/OpenSpec at commit `f1cd852f4edce22b8df9548a4df889172ca8ff25` (committed 2026-11-24), package version `2.2.0`.
Citations are `path:lines` at that commit; base URL `https://github.com/Fission-AI/OpenSpec/blob/f1cd852f4edce22b8df9548a4df889172ca8ff25/<path>`.

## Summary (for the decision)

- OpenSpec has **no "next batch" role**. It has no backlog and no skill that picks the next change. A change is created on request by `/opsx:propose` (default "core" profile), which writes proposal, delta specs, design, and tasks and then **stops**. It does not implement anything. So propose could fill the *planning* half of "next batch" once the factory has chosen what to build. The *choosing* stays with the factory.
- Sizing is guidance only: "one intent you can say in a sentence", split when "half the tasks could ship on their own", and a change should fit one branch/PR (docs/writing-specs.md:63-76, docs/team-workflow.md). Tasks are ordered "by dependency" in prose. They are not linked as a graph.
- `/opsx:apply` (skill `openspec-apply-change`) fits "build" well. It works through **all** pending tasks in one loop, ticks `- [ ]`→`- [x]` in tasks.md after each one, and pauses on ambiguity, design issues, scope creep, or errors. It does **not** tell the agent to run tests or lint, review code, commit, open a PR, or archive. It ends by suggesting review or verify, then archive.
- Overlap with our before-PR checkpoint is small. The tasks template requires each task to name its own verification (a test, a command), so tests run as part of tasks. The optional `/opsx:verify` (expanded profile only) does a spec-vs-code review (Completeness / Correctness / Coherence) that duplicates our code-review-against-spec. The project's check command, experience review, and security review are not in OpenSpec at all.
- One real conflict: **archive** rewrites `openspec/specs/` and moves the change folder. The docs recommend archiving **after the PR merges** but also allow it inside the PR. The factory must decide this and keep apply from archiving. Apply alone never archives.
- OpenSpec never touches git (docs/team-workflow.md "One rule"), so commit, PR, and babysitting stay entirely with the factory. Nothing collides there.

## 1. The change folder

Layout: `openspec/changes/<name>/` with `proposal.md`, `specs/<capability>/spec.md` (deltas), `design.md`, `tasks.md`, and `.openspec.yaml` metadata. The source of truth is `openspec/specs/` (docs/concepts.md ~L38-50; docs/cli.md:81-162).

The artifact graph is defined in `schemas/spec-driven/schema.yaml`. The artifacts are proposal → specs → design → tasks, and apply `requires: [tasks]` and `tracks: tasks.md` (schema.yaml:5-275).
- **proposal.md**: the "WHY". It has the sections Why, What Changes, Capabilities (new or modified, each needing a delta spec), and Impact. Length is 1-2 pages. A change must declare at least one capability, or set `skip_specs: true` in `.openspec.yaml` for refactor/tooling/docs work (schema.yaml:5-48).
- **specs/** (deltas): "WHAT", "a behavior contract, not an implementation plan". The sections are `## ADDED Requirements`, `## MODIFIED Requirements` (must hold the full updated block), `## REMOVED Requirements` (must give Reason and Migration), and `## RENAMED Requirements` (FROM:/TO:). Requirements use `### Requirement:` with `#### Scenario:`, keep descriptions to 500 characters or fewer, and state one behavior each (schema.yaml:50-161, esp. 97-134).
- **design.md**: "HOW". It is optional and only needed for cross-cutting work, new dependencies, security/perf/migration, or ambiguity. Sections: Context, Goals/Non-Goals, Decisions (schema.yaml:164-196).
- **tasks.md**: a checkbox checklist, `- [ ] X.Y description`, grouped under `## N.` headings. Only `x`/`X` counts as done. Each task MUST state how to verify it. Each group lands its own tests and docs. An optional `## Workflow follow-up` section holds untracked bullets such as "Archive the change after the project's review requirements are satisfied" (schema.yaml:199-266).

**Who writes them:** the agent, through `/opsx:propose` (core) or `/opsx:new` + `/opsx:continue` / `/opsx:ff` (expanded). The CLI provides per-artifact instructions (`openspec instructions <artifact|apply> --change <n> --json`) and status (`openspec status --change <n> --json`). Propose's guardrail reads: "authorizes planning only ... Do NOT implement the change ... stop and wait for a new user request to start the apply workflow" (src/core/templates/workflows/propose.ts:168-174).

**CLI** (docs/cli.md): `init`, `update`, `list` (changes; `--specs` for specs), `view`, `show`, `validate` (`--all/--changes/--specs/--strict/--json/--archived`), `archive`, `new change`, `status`, `instructions`, `templates`, `schemas`, `schema *`, `config`. `validate` checks structure, checks MODIFIED blocks against the main specs, and fails a change with zero deltas unless `skip_specs` is set (docs/cli.md:576-665).

## 2. Apply

Names: the legacy workflow used `/openspec:proposal`, `/openspec:apply`, and `/openspec:archive`. The current "OPSX" workflow uses `/opsx:propose`, `/opsx:apply`, and the rest (docs/opsx.md:317-328, 337-347). Skill name `openspec-apply-change`, command "OPSX: Apply". Spelling varies per tool: `/opsx:apply` (Claude Code), `/opsx-apply` (Cursor), `$openspec-apply-change` (Codex) (src/core/templates/workflows/apply-change.ts:214-233; docs/supported-tools.md:28-45).

What the prompt says (src/core/templates/workflows/apply-change.ts):
- Select the change: use the given name, infer it, auto-select when only one is active, otherwise run `openspec list --json` and ask (L38-45).
- Run `openspec status` and `openspec instructions apply --json`. This returns contextFiles, progress, and tasks with sourcePath and line. States are `blocked` (pause), `all_done` ("suggest review or verification as appropriate before archiving"), or proceed (L47-91).
- "**Implement tasks (loop until done or blocked)** For each pending task: ... Make the code changes required - Keep changes minimal and focused ... Mark the task complete at its returned `sourcePath` and `line`: `- [ ]` → `- [x]` - Rerun the apply instructions and confirm ..." (L111-120).
- Pause if the task is unclear, a design issue appears, work goes beyond the spec ("do not absorb it silently"), or there is an error (L122-127).
- Guardrails: "Keep going through tasks until done or blocked", "Update task checkbox immediately after completing each task", "Only mark a task `- [x]` when its specified behavior is fully implemented" (L189-205).
- On completion: "All tracked tasks are complete. Review or verify the change as appropriate before archiving. Review the completed work, then ask to archive this change." (L164-166, L14-16).
- **Not present:** the words test, lint, commit, PR, and archive-execution do not appear as instructions (grep on the file). Tests run only when a task's own "verify by ..." text calls for them (schema.yaml tasks instruction).
- Scope: all pending tasks of one change, not a subset. The user can interrupt. Apply "Can be invoked anytime" and allows artifact updates mid-way (L207-212). There is no approval stop beyond the pause conditions.

## 3. Choosing and sizing

- Choosing: nothing ranks or picks work. `/opsx:explore` is a thinking partner that hands off to propose (docs/opsx.md:179). Apply picks among *existing* changes.
- Size: docs/writing-specs.md:63-76, "A good change has one intent you can say in a sentence ... Signs a change is too big: ... Reviewing it would take an afternoon ... Half the tasks could ship on their own." docs/team-workflow.md maps one change to one branch and one PR. Tasks should be "small enough to complete in one session" (schema.yaml tasks; docs/concepts.md:343).
- Split / update vs new: docs/opsx.md:239-315 and docs/workflows.md:416-458 give a decision flow (same intent → update; "scope exploded" → new change; ship an MVP and start phase 2 fresh).
- Order: "Order tasks by dependency (what must be done first?)" is prose in a flat numbered checklist. There is no dependency graph between tasks or between changes. The artifacts within a change do have a graph (`requires`).
- In flight: several changes may be active at once (docs/concepts.md:210; docs/workflows.md:247-290). `/opsx:bulk-archive` resolves spec conflicts between them (docs/workflows.md:315-318). The recommended setup is one owner per change.

## 4. Archive

- `/opsx:archive` (src/core/templates/workflows/archive-change.ts): checks artifacts, counts tasks via `openspec list --json` and asks for confirmation if any are incomplete (L101-124), assesses the delta sync state and offers "Sync now (recommended)" / "Archive without syncing" (L125-157), runs `openspec-sync-specs` inline to merge the deltas into `openspec/specs/`, then validates with `openspec validate --specs` (L20-30, 159-187), and finally runs `mv <changeRoot> <changesDir>/archive/<target>` (L189-205). The target is `changes/archive/YYYY-MM-DD-<name>/` (docs/team-workflow.md "When to archive").
- CLI equivalent: `openspec archive <name> --yes` (`-y` is required for agents and CI), plus `--skip-specs` and `--no-validate` (docs/cli.md:667-760).
- `/opsx:sync` merges the deltas without archiving (docs/opsx.md:224).
- When: "**Archive after the PR merges (recommended).** ... once it's merged to your main branch, archive there (often a tiny follow-up commit ...)". Alternative: "Archive inside the PR ... noisier" (docs/team-workflow.md, "When to archive"). `openspec validate --archived` is meant as a pre-commit check that archived changes have all tasks ticked (docs/cli.md:576-610).

## 5. Agents and install

- About 40 tool ids are listed (`claude`, `cursor`, `codex`, `github-copilot`, `gemini`, `opencode`, `agents`, and others), mirroring `AI_TOOLS` in src/core/config.ts (docs/cli.md:81-120).
- Per tool, the setup writes skills `.../skills/openspec-*/SKILL.md` and/or commands `opsx-*` files, depending on the delivery mode (default `both`). For Claude Code these are `.claude/skills/openspec-*/SKILL.md` and `.claude/commands/opsx/<id>.md`. Codex is skills-only (`.agents/skills`). The `agents` id writes `.agents/skills/` (docs/supported-tools.md:1-75, 160-175).
- Profiles: the `core` profile (default) installs propose, explore, apply, update, sync, archive. The expanded profile adds new, continue, ff, verify, bulk-archive, onboard (`openspec config profile` + `openspec update`) (docs/opsx.md:68; docs/faq.md:67-69).
- `openspec init` writes `openspec/specs/`, `openspec/changes/`, `openspec/config.yaml` (project context and language), and the per-tool skill and command folders (docs/cli.md:140-162). **It writes no AGENTS.md or CLAUDE.md.** Older versions put marker blocks in them along with `openspec/AGENTS.md` and `project.md`. `openspec update` strips those (docs/supported-tools.md:173-175; docs/migration-guide.md:15-40). The skill sources are also vendored in `skills/openspec-*` in the repo.

## 6. OpenSpec's own checks

- `openspec validate` (structural and delta checks, `--strict`) is a deterministic CLI check (docs/cli.md:576-665).
- `/opsx:verify` (skill `openspec-verify-change`, **expanded profile only**) is an agent review of the implementation against the artifacts. It covers Completeness (tasks ticked, requirements present), Correctness (requirement implemented, "Check if tests exist covering the scenario"), and Coherence (design followed, patterns). Findings are graded CRITICAL/WARNING/SUGGESTION, "CRITICAL (Must fix before archive)", and skipped checks are never scored as passing (src/core/templates/workflows/verify-change.ts:57-206).
- Human plan review: docs/reviewing-changes.md names "two moments": review the plan after propose and before apply, then review the code with `/opsx:verify` before archive.

## Analysis for the factory

**Next batch.** The factory picks the item and scopes it to one PR. It can use writing-specs.md's "one intent / half the tasks could ship alone" test as its sizing rule. Then it calls `openspec-propose` (or `new`+`ff`) to write the change folder. Propose stops after planning by design, which fits the factory's spec-ready review. That review can run `openspec validate <name> --strict` and then a human or agent plan review (the moment that reviewing-changes.md calls "review the plan"). If one item proves too big, the pack's advice is to split it into several changes. Several changes can be in flight at once, but nothing in OpenSpec orders them.

**Build.** Call `openspec-apply-change <name>`. It does all tasks, ticks tasks.md, and stops at "ask to archive". Overlaps and conflicts with the before-PR checkpoint:
- *Ticks tasks*: harmless, and useful. tasks.md becomes the progress record, and the tick commits travel in the PR.
- *Tests*: run per task only when the task text says so. That is not a full suite, so the factory's check command is still needed. There is no lint step.
- *Review*: apply does none. `/opsx:verify` would duplicate code-review-against-spec. Either drop ours for verify when the pack is OpenSpec, or skip verify. Don't run both. Verify is not installed by default.
- *Commit/PR*: apply never does either, so no conflict.
- *Archive*: apply only *suggests* archiving. The factory must not let the agent follow that suggestion before the PR. Recommendation: archive after merge per the docs, as a follow-up, or inside the PR if the team accepts the noisier diff.
- *Pauses*: apply stops to ask a human on ambiguity or scope creep. In an unattended factory, those pauses need a route: fail the batch, or send it back to spec review.

**Unclear / not verified**
- How apply's "pause and wait for guidance" behaves headless. Nothing in the source defines a non-interactive mode for the skills. Only the CLI has `--yes` / `--no-interactive`.
- Whether `openspec instructions apply` can return a subset of tasks. The prompt implies it returns all pending tasks. I did not read the CLI's apply-instructions code (src/core/...) to confirm.
- I did not read README.md, docs/workflows.md, or the explore, continue, ff, and bulk-archive templates in full. Claims about them come from targeted greps.
- I did not check how `openspec/config.yaml` `context` and "operationGuidance" could inject our checkpoint rules into apply. Apply says to read them, but they "do not replace the built-in instruction" (apply-change.ts:78-91). They might be a hook for "run the check command before finishing".
