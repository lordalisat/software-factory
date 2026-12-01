# The backbone, the factory and the pack

Drafted 2026-11-25 and grilled the same day. Re-grilled on 2026-11-26, when the single "factory" layer was split into the backbone, the factory and the pack ([ADR 0003](../../docs/adr/0003-backbone-factory-and-pack.md)). Grilled again on 2026-11-27, adding unattended runs in containers, readiness and the retro over runs ([ADR 0006](../../docs/adr/0006-unattended-runs-in-containers.md)). Cut tickets from Slices. Terms are defined in [`GLOSSARY.md`](../../GLOSSARY.md), and decisions with lasting trade-offs are in [`docs/adr/`](../../docs/adr/).

## Why

Our agent-driven process works (on its first project, 12–24 Nov: 26 PRs in about 19 active hours), but it lives in one repo and on one machine:
- Its PR checklist sits in that project's `AGENTS.md`.
- Its run commands (`./check`, `./serve`, `./seed`) are that project's scripts, which the skills assume.
- Its planning is tied to one method, the Pocock skills.
- Its skills are installed in one person's `~/.agents` and `~/.claude`, including a personal `pr` skill.

A collaborator who clones the project gets none of the skills, and nothing stops them, or their agent, from skipping the process.

Two different jobs were mixed in that process:
- making sure what's built is good: is the spec ready, does the build match it, is it correct and secure;
- organising how work flows: which tickets can be picked up, what goes into one PR, how a PR gets to merged.

This repo makes both portable, shared and separate:
- the **backbone** makes sure work is good, and that everyone, person or agent, has the same tools at the same version;
- the **factory** is the shared process from a ready spec to a merged PR;
- the **pack** is how a project writes its specs, chosen per repo;
- conformance is **checked by CI**, so the structure holds even for someone who never runs an agent.

## Scope

- **v1**: a private repo under a personal account, with one pack (Pocock). Its users are the author's projects and 4Dotnet colleagues, who get read access to it. The parts are built so a second pack (OpenSpec) can be added without changing the backbone or the factory. v1 is built and tested on an example project in this repo (`example/`) and a sandbox GitHub repo, and existing projects then adopt it from inside themselves, following a written guide. v1 ends with unattended runs: batches built headless in containers, for Claude Code only.
- **Later**: see the Later section.

## Decisions

### Parts

1. **Three parts, by what they're for** ([ADR 0003](../../docs/adr/0003-backbone-factory-and-pack.md)).

   | Part | Contains | Per project? |
   |---|---|---|
   | Backbone | assurance: the checkpoints, the reviews, the doctor and CI; distribution: pins, the lock, `init`, `upgrade` and the CI template | shared, pinned |
   | Factory | the process from a ready spec to a merged PR: the checkpoints around a batch, opening the PR, babysitting it | shared, pinned |
   | Pack | the spec method, and the roles the factory calls: next batch, implement, close, spec check ([ADR 0005](../../docs/adr/0005-packs-fill-the-factorys-roles.md)); its setup step and setup check | chosen, pinned |
   | Project | `GLOSSARY.md`, `docs/adr/`, `CODING_STANDARDS.md`, specs, tickets, the manifest | the repo |

   - All three live in this repo, released together under one version. Packs live under `packs/<name>/`, and the backbone's code never imports from a pack. The repo is split when a part needs its own release cadence.
   - The `factory` CLI is backbone tooling despite its name. The repo and CLI keep their names for now.
   - Personal tooling (nono profiles, editor and shell setup, style skills such as `ponytail`) stays in each person's dotfiles and is never required.

2. **The factory and the backbone meet only at checkpoints.** The factory calls a checkpoint, and the backbone answers pass or fail with findings. The backbone never reads tickets, never orders work, and doesn't know where a pack keeps its specs. The factory never judges quality.

   | Checkpoint | When | What |
   |---|---|---|
   | Spec ready | before building | `spec-review`: an agent judges whether the spec has what's needed to build from |
   | Before-PR | in `build`, after the pack's implement | the check, `code-review`, `experience-review` when the diff touches a UI, and `security-review` |
   | CI | before merge | the frozen skills restore, the doctor and the check, for every PR from anyone (decision 13) |

   The spec's path is passed in at each checkpoint, and `open-pr` records it as a `Spec:` line in the PR body. CI's advisory reviews read it from there. A PR without a `Spec:` line gets the Standards axis only.

3. **Skills by part**, installed in each project ([ADR 0001](../../docs/adr/0001-upstream-skills-with-wrapping-overrides.md)).
   - **Backbone**:
     - upstream: `grilling`, `domain-modeling`, `codebase-design`, `tdd`, `writing-for-agents`: what the factory's flow and its other pinned skills call, and nothing more;
     - overrides: `code-review` (receives the spec's path and gives it to the upstream Spec axis) and `retro` (routes each finding to its part, decision 16);
     - owned: `spec-review`, `experience-review`, `security-review`, `clean-up`, `setup-factory`.
   - **Factory**: owned `build`, `open-pr` and `babysit`. It pins nothing upstream: how work is cut, built and closed is the pack's (decision 7, [ADR 0005](../../docs/adr/0005-packs-fill-the-factorys-roles.md)).
   - **Pocock pack**: upstream `grill-with-docs`, `to-spec`, `to-questionnaire` and `wayfinder` (with `research` and `prototype`, which it calls), the ways it reaches a spec; upstream `to-tickets`, `triage` and `implement`, and owned `batch`, which fill its roles; plus its setup step and setup check. `implement-spec` isn't pinned: it builds a whole spec at once, not one batch per PR.

   General-purpose skills (`grill-me`, `teach`, `handoff`, `wait-what`, `diagnosing-bugs`, `improve-codebase-architecture`) aren't pinned: each pin is a lock entry in every project, a name that can be shadowed and a reason to release, so they stay personal. A skill joins the pins when a pinned skill starts calling it.

   No part ships a skill with another part's skill name. A fork is the fallback only when an override can't express the change, and it records its upstream commit. Whether `security-review` is pinned from upstream or owned is settled when its ticket is cut.

### The manifest

4. **One machine-readable manifest**, `factory.yaml`, so the doctor can validate it and every skill reads the same facts. It holds:
   - the release the project pins;
   - the pack, by name, since its version comes with the release;
   - the run contract (decision 5);
   - the project's supported agents (decision 18);
   - accepted exceptions (decision 12).

   There's no pack binding: the spec's path travels with the work (decision 2). `AGENTS.md` and the README point at the manifest. Prose in `docs/agents/` stays for what needs explaining, such as the issue tracker's conventions.

5. **The run contract**: one command per role.
   - **check**: everything a PR must pass, as CI runs it;
   - **serve** and **serve stop**: the app on a throwaway database, with its URL, login and ports;
   - **seed**: data in every state a screen can show (optional);
   - **test one**: a single test file or name;
   - **ui**: the widths the UI is reviewed at, or none;
   - **coverage** (optional): the tests with coverage, writing an lcov or Cobertura report to a path the manifest names. Line coverage feeds readiness and the impact label; it isn't the criterion coverage ADR 0004 dropped.

   In a repo we own, these are `./check`, `./serve` and `./seed` from a stack template. In a client's repo (later), they map onto what's there (`npm run verify`, `docker compose up`), and nothing is added to its root but the manifest.

6. **A pack template** supplies the pack's pinned and owned skills, its **roles** (decision 7), a **setup step** that `init` runs, and a **setup check** that the doctor runs as one conformance rule. The doctor also checks that each role names a skill the release pins or the pack owns, for that pack. Pocock's setup writes the issue tracker and triage label docs. OpenSpec's would run `openspec init`.

### The factory

7. **The pack fills the factory's roles** ([ADR 0005](../../docs/adr/0005-packs-fill-the-factorys-roles.md)). The pack template names a skill for each:
   - **next batch**: the spec's path, the batch and a one-line description. Pocock: `batch` reads the ticket graph (`Blocked by:`, `Status:`) that `to-tickets` cut, and proposes unblocked tickets that belong together and fit one PR. OpenSpec (later): one change.
   - **implement**: build the batch. Pocock: `implement`. OpenSpec: `/opsx:apply`.
   - **close**: make the batch's closing changes on the branch and return the PR's closing lines. Pocock: marks markdown tickets `resolved`, or returns `Closes #N` for GitHub issues. OpenSpec: archives the change in the PR.
   - **spec check** (optional): a mechanical spec check before spec ready. Pocock names none; OpenSpec: `openspec validate --strict`.

   The manifest names only the pack; the roles come from the pinned release's pack template.

8. **`build` runs a batch through the checkpoints.** It asks next batch for a batch and goes on once the person agrees, or takes a batch it's handed. It runs the spec check, if any, and spec ready, and refuses while the spec isn't ready. It calls the pack's implement, passing its questions to the person. In a run, a question blocks the batch instead (decision 26). Then it runs the before-PR checkpoint, fixes what it finds, and runs it again until it's clean, recording the results against the commit they ran on. It calls close, then `open-pr`.

9. **`open-pr` is the one way finished work becomes a PR.**
   - It requires before-PR results for the current commit. If the branch has changed since, it runs the checkpoint again.
   - It writes the PR body from the repo's PR template, with the checkpoint's findings as evidence, a `Spec:` line, and close's lines, copied without knowing the tracker.
   - It opens the PR and starts `babysit`.
   - It doesn't rebase or check that the branch is up to date with main; the ruleset does.

   A project's `AGENTS.md` says "finish with `open-pr`" instead of listing steps. It replaces the personal `pr` skill.

10. **`babysit` watches one PR** until it's merged, closed, or idle for a set time, and then reports.
    - **It may**: fix CI failures; bring its branch up to date by merging the default branch into it, resolving conflicts, never rebasing; make changes a review comment asks for concretely; rerun the before-PR checkpoint after each fix and update the PR's evidence; and reply to every comment it handles, saying what it changed.
    - **It asks first**: about comments that question the design or the spec, comments it disagrees with, and anything that widens the PR's scope.
    - **It never**: merges, force-pushes, resolves someone else's thread, or dismisses a review.
    - **Where it runs**: in the person's agent session, as a loop where the agent supports one. Elsewhere it makes one pass each time it's run. In a run, as short passes in containers (decision 27).

### Everyone gets the same tools

11. **Skills are installed per project, pinned, for every agent.**
    - The project's `skills-lock.json` holds exactly the entries the manifest's release lists: upstream skills (including the renamed `upstream-<name>` copies), owned skills, and the pack at its pinned version. The lock records each skill's source, commit and content hash.
    - The skills CLI restores them with `npx skills install` (an alias of `experimental_install`; the CLI's version is pinned, since the command is still marked experimental). `--frozen-lockfile` is the default in CI.
    - The devcontainer's post-create step runs that restore, so opening the repo is enough.
    - _Not a personal global install_: a collaborator wouldn't have it, and versions would drift between people.
    - _Not only a Claude Code plugin_: it reaches Claude Code users only, and even then each user must install it, since a repo's `enabledPlugins` doesn't install anything.

12. **The doctor checks structure, by conformance rules.** `factory doctor`:
    - validates the manifest against its schema;
    - checks that every run contract command exists and is executable;
    - runs the pack's setup check;
    - checks that `skills-lock.json` holds exactly the entries the manifest's release lists, and that installed content matches the lock's hashes;
    - checks that the Claude Code mirror matches `.agents/skills/` (decision 18);
    - checks that `AGENTS.md` points at the manifest and `open-pr`;
    - checks that the CI workflow matches the pinned release's template;
    - warns about shadowing: when a personal skills folder of any supported agent has a name from the lock. The folders are `~/.claude/skills`, `~/.agents/skills` (Codex, Pi, OpenCode), `~/.config/opencode/skills` and `~/.pi/agent/skills`.

    It doesn't run `check`. It prints one line per rule, with a fix for each failure. A project can list accepted exceptions in the manifest, each with a reason. The doctor fails if the list grows compared with the default branch, so it can only shrink.

    Agents settle a name clash differently. In Claude Code, a personal skill beats a project one, silently. Pi keeps the first one it finds, with a warning. Codex doesn't merge them. So `open-pr` and `build` refuse to run while a skill they use is shadowed, and name the skill and the folder. Skills this repo now provides leave the author's personal folders on migration, including `pr`.

13. **CI enforces it, for every PR, from anyone** ([ADR 0002](../../docs/adr/0002-ci-from-a-copied-workflow-template.md)).
    - `factory init` copies a workflow template into the project. It fetches the release named in the manifest with a read-only token stored as a repo secret, using `npx --allow-git=root`, since npm 12 doesn't fetch from git by default. It then runs `npx skills install --frozen-lockfile`, `factory doctor` (after the restore, so it sees the installed skills) and the run contract's `check`.
    - _Not a reusable workflow_: GitHub shares a private repo's reusable workflow only with private repos of the same owner.
    - The project's ruleset requires that job on the default branch, and requires branches to be up to date, so no PR merges around it, whether a person or an agent wrote it.

14. **Agents get early warning where they can.**
    - `build` refuses to build while spec ready fails. `open-pr` refuses while the doctor or the check fails, or a skill it uses is shadowed, and says why. That works in every agent.
    - Where an agent has session hooks, its adapter also runs `factory doctor` at the start of a session: a `SessionStart` hook in Claude Code's shared `.claude/settings.json`, a `SessionStart` hook in `.codex/hooks.json`, a plugin in OpenCode, an extension in Pi. Codex hooks and Pi extensions run only once each person trusts them.
    - None of this is enforcement; CI is (decision 13). Managed settings aren't used; revisit only if a client team on Claude Enterprise needs it.

15. **The `factory` CLI is the same tool for people, agents and CI.**
    - Commands: `doctor`, `review`, `init`, `upgrade`, `readiness`, `run`, `answer`, `retro`.
    - Helper commands the owned skills call: `roles`, `before-pr`, `shadowed`, and `doctor --session-start` for the session hooks. Added 2026-11-30: the mechanical parts of `build`, `open-pr` and `babysit` (reading the roles, recording before-PR results, finding shadowed skills) are tested CLI code, and they're the same in every agent, which decision 19's fallbacks need.
    - It's plain Node, run with `npx` from a tag of this repo, so it needs no install and is pinned like the skills. While the repo is private, that needs read access to it.
    - _Not logic inside skills_: a person without an agent, and CI, couldn't run it.

16. **Retro routes each finding to its part**:
    - something only this project needs goes into its standards, checks or scripts;
    - something about writing specs (the pack template), the process (the factory), or assurance and tools (the backbone) becomes a GitHub issue on this repo, labelled `needs-triage`, with the project, the evidence, the part and a proposed change. Read access is enough to open one, so every user can feed findings back. Where the agent can't open an issue, `retro` prints it ready to paste.

    Triage in this repo turns accepted issues into tickets in `.scratch/`, which stays the working tracker. `CONTRIBUTING.md` describes a good finding and how triage handles it.

17. **Upgrades are PRs.** `factory upgrade` moves the manifest's release, the lock entries and the copied workflow together. A scheduled workflow in each project opens that PR when a new release comes out. An upstream bump is a release, so it reaches projects the same way. Releases follow semver, and a major version notes what a project must change.

### Any agent

18. **An agent-neutral core, plus thin adapters.**
    - The core works the same in every supported agent:
      - the manifest, the `factory` CLI and CI;
      - `AGENTS.md`, which Codex, OpenCode and Pi read natively;
      - skills in the Agent Skills format (`SKILL.md`) in the project's `.agents/skills/`, the project folder Codex, OpenCode and Pi read.
    - The manifest lists the project's agents. `factory init` and `factory upgrade` write an agent adapter for each:
      - Claude Code doesn't read `.agents/skills/`, so it gets the skills mirrored into `.claude/skills/` by the skills CLI (links; on Windows, junctions or copies when links fail), a `CLAUDE.md` of one line (`@AGENTS.md`), and the session hook. Claude Code reads `AGENTS.md` natively only when no `CLAUDE.md` or `CLAUDE.local.md` exists, so the one-line `CLAUDE.md` stays;
      - the others get only their session hook.
    - `init` creates `.claude/` before installing when Claude Code is listed, since the skills CLI only mirrors into an existing agent folder.
    - _Not Claude Code first with ports later_: the four would drift apart.

19. **Owned skills are written for any agent.**
    - An owned skill names capabilities, never one agent's tools: "ask the user" (not `AskUserQuestion`), "in a fresh context" (not the `Agent` tool), "run the `code-review` skill" (not `/code-review` or the `Skill` tool).
    - A capability some agents lack gets a fallback in the same sentence. For example, the before-PR reviews run as parallel sub-agents where the agent has them, and otherwise through `factory review`. `babysit` loops where the agent can, and otherwise makes one pass.
    - The repo's own `check` includes a skill lint. It fails an owned skill on one agent's tool names, environment variables (`$CLAUDE_*`) or folders (`.claude/`) outside the adapters. On upstream skills it only warns: we can't edit them, and the release trial (decision 21) is the real test. An upstream skill that actually breaks in a supported agent gets an override, and an upstream PR is offered either way.

20. **Reviews can run outside the agent.** `factory review <axis>` runs one review in a fresh headless session (`claude -p`, `codex exec`, `opencode run`, `pi -p`).
    - Locally it uses the person's own agent, from the command line or their config.
    - In CI it uses the agent the manifest names, so results are comparable and the API cost sits on one key. CI runs a review only when the project provides that key.
    - A CI review is advisory: it posts its findings as a PR comment and never blocks a merge. The required job (decision 13) needs no agent.

21. **Every release is tried in every supported agent.** Before a release, one small change goes through `build` and `open-pr` to a PR in a scratch repo, with each supported agent. The release notes record the result per agent. A supported agent that fails blocks the release, or leaves the supported list with a note. An agent joins the list when someone who uses it offers to run its trial; Cursor and GitHub Copilot are candidates after v1.

22. **`setup-factory` (and `factory init`) prepares a project**:
    - writes the manifest;
    - installs the pinned skills and the pack, and runs the pack's setup step;
    - adds the CI workflow, the PR template, each agent's session hook and the devcontainer restore step;
    - for a stack it has a template for, scaffolds `./check`, `./serve` and `./seed`;
    - proposes the ruleset and the token secret.

    The first stack template is .NET + React, taken from the scripts of the project the process started on.

### Unattended runs

23. **`factory run` builds batches unattended, each in a container** ([ADR 0006](../../docs/adr/0006-unattended-runs-in-containers.md)).
    - It runs on the person's machine, outside any sandbox, since it starts the containers.
    - It asks the pack's next batch role until it has the run's plan: a list of batches. The person approves the list once, and the batches then run without asking. Merging each PR stays the person's.
    - Each batch runs `build` headless in a fresh container built from the project's devcontainer, two at a time by default (`--parallel N`).
    - v1 runs Claude Code only. The release trial (decision 21) covers interactive use in all four agents.
    - It refuses to start while the doctor fails, the devcontainer doesn't build, or the GitHub token or agent credential is missing, and says what to fix. Readiness findings only warn.

24. **A batch's container reaches only its own work.**
    - Its code is a `git clone --shared` of the person's checkout, with the checkout's objects mounted read-only and the remote pointed at GitHub. _Not a worktree_: it shares the checkout's `.git/hooks` and `.git/config`, so a hook written in the container would run on the host.
    - Package caches (npm, NuGet) are shared volumes, so a fresh clone isn't a fresh restore.
    - It gets a fine-grained GitHub token for the project's repo (contents and pull requests), the agent's subscription token and the run folder. No ssh-agent, no container socket, no other host mounts, and no merge rights.
    - The network is open in v1.

25. **Run state is the factory's own**, under `.factory/runs/<run>/` in the person's checkout, gitignored. Per batch: its place in the plan, stage, cycle, before-PR findings per commit, an append-only journal and any blocked question. The PR stays the record others see.
    - A batch whose before-PR checkpoint isn't clean after five cycles is blocked, not tried again.
    - A failed checkpoint's findings are the next cycle's input.

26. **A batch that needs the person stops; the others go on.**
    - **Blocked**: when the pack's implement asks a question, or `babysit` meets a comment that questions the design, the spec or the scope, the batch records the question and its container exits. `factory answer <batch>` resumes it in a fresh container from its journal and the answer.
    - **Paused**: when the agent hits its usage limit, `factory run` starts nothing new and says when the limit resets. `factory run --resume` continues each paused batch from its journal. A pause isn't a cycle.

27. **In a run, babysitting is short passes.** `factory run` polls each of the run's PRs. On a failing check, a new comment or a branch behind the default branch, it starts one `babysit` pass in a fresh container for that PR. Nothing sits idle on the agent's quota.

28. **The before-PR checkpoint labels each PR's impact**: low, medium or high, with its reason, in the PR's evidence. It weighs the diff's size and paths (auth, migrations, CI, the manifest), the coverage of the changed lines where the run contract has `coverage`, and an agent's judgement. v1 never merges on it: the labels are the evidence auto-merge would need (Later).

29. **`factory readiness` reports what a project lacks for agents to build good code.** It's separate from the doctor: advisory and ranked, one line per finding with a fix, and it never fails. v1 reports only what files and commands show:
    - a devcontainer that builds;
    - a check that runs lint, format, typecheck and tests;
    - tests by kind (unit, integration, end-to-end), their count, and how long `check` and test one take;
    - coverage from the `coverage` role, or that there's none;
    - CI running the check, and a ruleset on the default branch;
    - `CODING_STANDARDS.md` and `GLOSSARY.md`;
    - which external quality tools are configured (decision 30), listed, not a finding.

30. **External quality tools are inputs, not dependencies.** SonarQube, Codecov, CodeRabbit and the like reach a PR as GitHub checks or review comments, and `babysit` handles them like CI and a person's comments. The factory calls no tool's API, and none replaces the before-PR checkpoint, which runs before the PR exists.

31. **A run can be retro'd from what its agents did.**
    - `factory run` captures each session's event stream (`claude -p --output-format stream-json`) to `.factory/runs/<run>/<batch>/<session>.jsonl`, redacting the run's known secrets as it writes.
    - When a run ends, it writes a **digest** without an agent: identical tool calls repeated in one session, commands that failed or weren't found, edit-run-fail loops on one file, time and tokens per stage, and skills invoked against those expected.
    - `factory retro <run>` gives the `retro` override the digest with excerpts, the before-PR findings per cycle, the commits, the PRs' review comments (people, review agents, external tools), the blocked questions with their answers, and the impact labels. It looks for:
      - findings that recur across batches: a lint rule or standard for the project;
      - findings people or external tools raised that the reviews missed: a gap in a review skill, for the backbone;
      - review findings the person dismissed: noise, for the backbone;
      - questions the spec should have answered: for the pack and spec ready.

      It routes each as in decision 16.

## Acceptance

- A1. A collaborator with read access to this repo, who clones a project and opens its devcontainer, has the pinned skills and pack for their agent, without installing anything else.
- A2. `factory doctor` passes on a conforming project. On a project missing any manifest key, command, lock entry, CI step or pack setup, it fails and names it with a fix.
- A3. A PR whose `check` fails, or whose lock differs from the manifest's release, can't merge.
- A4. A personal skill with the name of any skill in the project's lock, in any supported agent's personal folder, makes the doctor warn. It makes `build` and `open-pr` refuse when they use that skill.
- A5. `setup-factory` with the Pocock pack leaves a fresh project where `/to-spec`, `build` and `open-pr` work and the doctor passes.
- A6. `build` refuses to build from a spec `spec-review` judges not ready, and says what's missing.
- A7. No backbone or factory skill or CLI command names `.scratch`, `openspec/`, `./check`, `./serve` or a port. It reads them from the manifest or receives them as input.
- A8. A new release, including one that only bumps an upstream pin, reaches a project as a PR that moves the manifest, the lock and the CI workflow together.
- A9. A retro finding names the part it belongs to. One about the pack, the factory or the backbone becomes a `needs-triage` issue on this repo, or is printed ready to paste.
- A10. With each of Claude Code, Codex, OpenCode and Pi, a collaborator can run the pack's spec commands, `build` and `open-pr` on a project, and the doctor passes.
- A11. An owned skill naming an agent-specific tool, environment variable or folder outside an adapter fails this repo's own `check`. An upstream skill doing so makes it warn.
- A12. The before-PR reviews each get a fresh context in an agent without sub-agents, through `factory review`.
- A13. Running `code-review` invokes the override, which calls `upstream-code-review`, in every supported agent.
- A14. Adding an accepted exception to the manifest fails the doctor; removing one passes.
- A15. A PR opened by `open-pr` carries the before-PR checkpoint's findings for its head commit, a `Spec:` line and the closing lines the pack's close returned.
- A16. `babysit` fixes a failing CI run on its PR and answers a review comment asking for a concrete change, without merging, and asks before acting on a comment that questions the design.
- A17. `factory run` on the example project builds an approved list of two batches in two containers at once, and opens a PR for each, without the person.
- A18. A question from the pack's implement blocks only its batch. `factory answer` resumes it, and it reaches a PR.
- A19. An agent in a batch's container can't write the person's checkout's `.git`, reach the ssh-agent or the container socket, or merge.
- A20. A usage limit pauses the run's batches, and `factory run --resume` continues them without losing finished stages.
- A21. When a PR of a run falls behind the default branch, a `babysit` pass merges the default branch into it, without force-pushing.
- A22. Every PR from `build` carries an impact label with its reason.
- A23. `factory readiness` on a project without a devcontainer, lint, tests or coverage names each, with a fix, and exits zero.
- A24. Each session in a run has a transcript with the run's secrets redacted, and the run's digest counts identical tool calls repeated in a session.
- A25. `factory retro <run>` turns a finding the reviews missed and a person or external tool raised into a finding for the backbone.

## Slices

1. **Manifest and doctor**: the `factory.yaml` schema, the run contract rule, accepted exceptions, and the example project with its manifest written by hand.
2. **CI**: the workflow template that fetches this repo with a token, copied into the sandbox repo, and the sandbox's ruleset requiring it.
3. **Pinned skills, any agent**: the upstream pins and the Pocock pack template (with its setup step and check) installed per project in the example project under `.agents/skills/`, mirrored for Claude Code, restored by its devcontainer; the shadowing rule; the skill lint.
4. **Assurance**: `spec-review`, `security-review`, the `code-review` override receiving the spec, `experience-review` and `clean-up` as owned skills, `factory review`, and the session hook for each agent.
5. **Factory**: the Pocock pack's roles (`batch` among them), `build` with its checkpoints, `open-pr` with the PR template, and `babysit`.
6. **Setup and upgrades**: `setup-factory`/`factory init`, the .NET + React stack template, `factory upgrade` and the scheduled upgrade workflow.
7. **Retro routing**: the `retro` override.
8. **Agent matrix**: the release trial of decision 21, scripted as far as the agents allow, and run for the first release.
9. **How to adopt**: a guide for adopting v1 from inside an existing project: setup, the run contract mapping, CI and the ruleset, checking the result, and removing the personal skills.
10. **Unattended runs**: `factory run` with its plan and approval, containers from the devcontainer with shared clones and credentials, run state, `factory answer`, paused runs, and `babysit` passes.
11. **Readiness and retro**: the `coverage` role, `factory readiness`, the impact label, transcripts and the digest, and `factory retro` through the `retro` override.

## Later

- **A second pack**: OpenSpec, on InnovationRadar, set up with `factory init`, with a collaborator's clone as the test of A1. Its pack template supplies `openspec init` as setup, and fills the roles with one change as the batch, `/opsx:apply`, archiving in the PR, and `openspec validate --strict`. Start from `research/openspec.md`; open questions there include what `apply` does with no person to answer its pauses.
- **Mechanical acceptance coverage** ([ADR 0004](../../docs/adr/0004-agent-judgement-over-mechanical-coverage.md)): a pack command printing a spec's criterion IDs, a run contract command printing the IDs tests name, and a checkpoint that fails on the difference. It comes back if agent reviews miss untested criteria.
- **Babysitting from CI**: a workflow that runs a headless agent on PR comments and failures, which needs its own decision about unattended pushes with a repo secret.
- **Client repos**: making the repo public, vendoring it, an Azure Pipelines template, and GitLab and Azure DevOps issue-tracker templates.
- **Auto-merge on impact**: GitHub's auto-merge for low-impact PRs once CI passes, after the labels have been compared with the person's judgement over about 30 PRs. The agent never gets merge rights.
- **A network allowlist** for batch containers, through a proxy.
- **Judged readiness findings**, such as whether risky paths are tested, by an agent.
- **Unattended runs in other agents**, and **runs in CI or the cloud**.
- **Renaming** the `factory` CLI, and splitting the repo by part.
