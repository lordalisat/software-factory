# Reference

Everything the factory does, in detail. The [README](../README.md) is the overview; terms are in [`GLOSSARY.md`](../GLOSSARY.md), and decisions with lasting trade-offs in [`adr/`](adr/).

## The `factory` CLI

Plain Node (22 or later), run with `npx` from a tag of this repo, with nothing to install.

```sh
npx -y --allow-git=root 'github:lordalisat/software-factory#v0.2.0-rc.3' doctor
```

From npm 12, npm doesn't fetch packages from git unless told to, so `--allow-git=root` is needed. It allows only this repo's CLI to come from git, not its dependencies.

`factory doctor` verifies a project's structure against its pinned release. It prints one line per conformance rule, with a fix for each failure, and exits non-zero when a rule fails. Its conformance rules so far:

- **manifest**: `factory.yaml` exists and is valid YAML.
- **manifest schema**: it matches the manifest's schema.
- **run contract**: every run contract command exists and is executable. It runs none of them, and never `check`.
- **skills lock**: `skills-lock.json` holds exactly the skills the release pins for the backbone, the factory and the manifest's pack: none missing, none extra, each from the pinned source and commit, and overrides' upstream copies under their `upstream-` name. It also holds the release's owned skills and the pack's, from this repo at the release's tag, each with the content hash of the release's own folder. The project's own skills, the ones the manifest lists under `skills`, may be in the lock too; one named like a skill the release pins fails, as a name clash.
- **installed skills**: each skill installed under `.agents/skills/` (or `.claude/skills/` when `claude-code` is the only agent listed, where the skills CLI installs them then) matches its hash in the lock. A skill not installed yet passes; `npx skills install` restores it.
- **skills mirror**: when the manifest lists `claude-code` with at least one agent that reads `.agents/skills/` (`codex`, `opencode` or `pi`), each skill in the lock that's installed under `.agents/skills/` is also in `.claude/skills/` with the same content, and none is only there, so Claude Code sees the same skills as Codex, OpenCode and Pi. The skills CLI mirrors them as links with `--agent claude-code`.
- **pack roles**: the pack template of the manifest's pack names a skill for each role (next batch, implement, close, and optionally spec check), and each is one the release pins or the pack owns, for that pack.
- **pack setup**: the pack template's setup check passes on the project, such as the Pocock pack's issue tracker and triage label docs. The doctor reports the check's own problems and fixes.
- **CI workflow**: `.github/workflows/factory.yml` and `.github/workflows/factory-upgrade.yml` are the release's workflow templates (`templates/factory.yml` and `templates/factory-upgrade.yml`), byte for byte.
- **accepted exceptions**: each exception names a rule a project can be excused from, and none is new compared with the default branch (`origin/HEAD`, else `origin/main` or `origin/master`). Outside a git repo with that remote there's nothing to compare with, so CI needs the default branch fetched. A default branch with no `factory.yaml` yet, as when adopting the factory, has nothing to compare with either: the PR's exceptions are the starting list.
- **shadowing**: no personal skills folder has a skill with the name of one in the lock: `~/.claude/skills`, `~/.agents/skills` (Codex, OpenCode, Pi), `~/.config/opencode/skills` and `~/.pi/agent/skills`. Some agents prefer a personal skill over the project's, silently. It only warns (`!`), never fails, and can't be excused; in CI there are no personal folders.

A rule listed as an accepted exception prints as excused, with its reason, instead of running.

`factory init [--pack <pack>] [--agents <agent>,…] [-- <setup step arguments>]` prepares a project; [the adoption guide](adopting.md#2-run-factory-init) lists what it writes. When stdin and stdout are both terminals, it asks for each choice no flag made: the agents (ticking each whose program, such as `claude`, is on the PATH; Enter keeps the ticks, a comma list replaces them, and none is refused), the pack when the release has more than one, and each of the pack's setup questions not given after `--`, passed to the setup step as `--<flag> <value>`. A `factory.yaml` the project has gives the pack and agents. Having asked anything, it shows the choices and the equivalent command, and writes nothing unless the person goes on (exit 1 otherwise). Anywhere else, as agents and CI run it, it asks nothing: the pack is the only one, the agents all four, and the setup step takes its own defaults. It stops, having written nothing, when the project commits a skill of its own under `.claude/skills/` or `.agents/skills/` named like one the release pins, which installing would replace: rename the project's skill (its folder and its `name:`), then run init again. Init and `factory upgrade` run the skills CLI with `TMPDIR` set to the project's `.factory/tmp`, so its clones stay inside the project. It prints a note when it appends its section to an existing `AGENTS.md`, to check it for steps before a PR, and a warning when it writes the default `test-one: ./check --one` for a `./check` that doesn't mention `--one`.

`factory find-shadowed <skill>...` asks the same about the skills given: it names each one a personal folder shadows, with the fix, and exits 1 if any is. `build`, `implement-and-review`, `open-pr` and `babysit` use it to refuse while a skill they use is shadowed.

`factory roles` prints the skill that fills each of the factory's roles (`next-batch`, `implement`, `close`, and `spec-check` when the pack names one), one `<role>: <skill>` line each, from this release's template of the manifest's pack. `build`, `implement-and-review` and `open-pr` read their roles there, never from a pack's own files.

`factory before-pr` keeps the before-PR checkpoint's results against the commit they ran on, in `.factory/before-pr/<commit>.md` at the repo's root (the folder ignores itself with its own `.gitignore`):

- `record <results-file>` records a cycle's results for HEAD, passed or failed. The file starts with `before-pr: pass | fail` and a `spec:` line, and has a `## Check`, `## Standards`, `## Spec`, `## Experience` and `## Security` section, and a `## Impact` section: the agent's impact label, `impact: low | medium | high`, then its reason. It refuses over uncommitted changes, since the checkpoint didn't run on a commit. It records the label with the agent's reason and what it weighed in the branch's diff against `origin/HEAD`: the lines changed, the auth, migration, CI and manifest paths touched, and the share of changed lines covered in the report `run.coverage` names (or that coverage wasn't known). A change touching those paths, of more than 400 lines, or with under half its changed lines covered is never low: it raises a low label to medium and says why. Nothing merges on the label; it reaches the PR's evidence with the rest of the results.
- `show` prints HEAD's results, and exits 1 when there are none for HEAD (naming the latest commit that has some) or they failed. `open-pr` opens a PR only after it exits 0.
- `carry <path>...` carries the latest passing results to HEAD when every commit since changes only the given paths: the files the pack's close role changed, which `open-pr` runs. It refuses otherwise, so any other change runs the checkpoint again.

`factory review <axis> [<spec-path>] [--agent <agent>] [--base <ref>]` runs one review in a fresh headless agent session, for an agent without sub-agents and for CI. The session starts from only the axis's brief, the diff (`git diff <base>...HEAD`, base `origin/HEAD` by default) and the spec when given. The axes are the names the review skills give their fallback, and their briefs come from those skills, shipped with the release:

- `spec-review <spec-path>`: the spec-ready checkpoint, from `skills/spec-review/REVIEW.md`; it reads the spec, not the diff;
- `security`: from the brief at the end of `skills/security-review/SKILL.md`;
- `experience-review [<spec-path>]`: from `skills/experience-review/REVIEW.md`. It serves the app and drives a browser, so it runs only locally (CI skips it), and Claude Code gets `Write` and any command (`--allowedTools Read,Grep,Glob,Write,Bash`) and Codex `--sandbox workspace-write` with network access.
- `code-review [<spec-path>]`: from the brief at the end of `skills/code-review/SKILL.md`, which follows the project's installed `upstream-code-review`; without a spec, only its Standards axis runs.

Locally it runs the person's own agent, from `--agent` or `agent:` in `~/.config/factory/config.yaml`: `claude -p` (limited to reading files and `git diff`, `log` and `show`), `codex exec --sandbox read-only`, `opencode run` or `pi -p`. It exits with the agent's exit code.

In CI (`GITHUB_ACTIONS=true`) it runs the agent listed first under `agents` in `factory.yaml`, takes the spec from the PR body's `Spec:` line when none is given, diffs against the PR's base branch, and posts the report as a PR comment with `gh`. Without the agent's API key (`ANTHROPIC_API_KEY` for `claude-code`, `OPENAI_API_KEY` for `codex`, either for `opencode` and `pi`) it prints that the review is skipped and exits 0, as it does for `spec-review` on a PR without a `Spec:` line. A verdict of fail still exits 0: the review is advisory. The agent reads a diff anyone with push access wrote, so it gets only the API key it runs on, never the GitHub token, and any of the job's secrets in its report is redacted before it's printed or posted.

`factory run <spec-path> [<item>...] [--parallel N]` builds batches to PRs with no one at the keyboard ([ADR 0006](adr/0006-unattended-runs-in-containers.md)). Run it on your machine, outside any sandbox, from the checkout:

- It starts nothing while a credential is missing, Claude Code isn't under `agents`, the doctor fails, there's no `.devcontainer/devcontainer.json` or no podman or docker, or the devcontainer doesn't build (`npx @devcontainers/cli@0.72.0 build`), and it names each fix. The credentials are `FACTORY_GITHUB_TOKEN`, a fine-grained token for the project's repo with Contents and Pull requests read and write, and `CLAUDE_CODE_OAUTH_TOKEN`, from `claude setup-token`. Once those pass, it prints `factory readiness --quick`'s findings as warnings, before any container starts; they never stop the run.
- **The plan**: given only a spec, it asks the pack's next-batch role, each time in a fresh container, for the batch after those planned so far, until the role proposes none. It prints the plan and asks you to approve it once; nothing builds before a yes. Given items too, they are the one batch, and typing them is the approval.
- **The batches** then build without asking, two at a time by default (`--parallel N`). Each batch's code is a `git clone --shared` of the checkout in `.factory/runs/<run>/<batch>/code`, its remote the GitHub https URL and its own `.git`. Its container gets the checkout's git objects read-only, its batch's folder, the machine's `factory-cache` volume (npm's and NuGet's caches) and the two tokens, as `GH_TOKEN` and `CLAUDE_CODE_OAUTH_TOKEN`, and nothing else: no ssh-agent, no container socket, no other host path. It fetches from GitHub, runs the devcontainer's `postCreateCommand`, then `claude -p` with `build`, which finishes with `open-pr`.
- **Run state** is the run folder's, gitignored: `plan.json`, and per batch `state.json` (its place in the plan, its items, its stage, its before-PR cycle, the findings per commit, under `code/.factory/before-pr/`, and its PR) and an append-only `journal.jsonl`. The factory derives them from the session's event stream as it comes: the stage is the skill it last invoked, and a cycle each `factory before-pr record`. A batch whose checkpoint isn't clean after five cycles is blocked: its container is stopped and it isn't tried again, while the others go on. The run exits 0 when every batch is done, else 1.
- **Paused runs**: when a session hits the agent's usage limit (a rejected `rate_limit_event`, or a result saying the limit was reached), its batch is paused, not failed: its container is stopped, `state.json` records the stage it paused in and when the limit resets, and nothing new starts after it: no batch, no babysit pass, no planning session, and the run stops polling its PRs. The run says at once when the limit resets. A babysit pass cut short pauses its batch with its events unhandled, and a planning session keeps the plan so far in `planning.json`; `--resume` watches the run's open PRs again, and goes on planning before it asks for approval. After then, `factory run --resume [<run>]` (the latest paused run by default) continues each paused batch in a fresh container on its kept clone, its prompt naming the stages its journal shows finished, the stage it paused in and its before-PR results, and builds the batches the pause kept from starting. A pause isn't a cycle, and re-recording a commit already checked doesn't count as one either.
- **A question blocks only its batch.** Nobody can answer in a run, so a session that needs the person ends with a last line `question: <the question>`. The batch is blocked with the question in its `state.json`, its container gone, and the run reports it with the command that answers it, while the other batches go on. `factory answer <run>/<place> [<answer>...]` (or just `<place>` for the latest run; without an answer it shows the question and asks you) resumes it in a fresh container, on its code as it was left, from its journal, the stage it stopped in and your answer, and it goes on to a PR. It exits 0 when the batch is done, else 1.
- **Its PRs are babysat in short passes.** Once a batch opens its PR, the run polls it every five minutes with `gh` and your GitHub token. A failing check on its head, the branch behind its base, or a comment or review not yet handled starts one `babysit` pass for that PR, in a fresh container on the batch's clone, with its transcript at `babysit-<n>.jsonl`; an event a pass has seen starts no other, and no container runs between events. A pass whose report asks the person something, such as a comment questioning the design, the spec or the scope, pushes nothing and blocks the batch with the question, answered with `factory answer` as for a build. A PR stops being watched when it's merged, closed, or idle for an hour, and a PR still with events after ten passes is blocked.
- Each session's event stream (`--output-format stream-json`) is written as it comes to `<batch>/build.jsonl` (a resumed one's to `<batch>/resume-<n>.jsonl`, an answered one's to `<batch>/answer-<n>.jsonl`) (the plan's to `plan/next-batch-<n>.jsonl`), and the container's other output beside it as `.log`, both with the two tokens redacted.
- **The digest**: when the run ends or pauses, even before any batch, and again when a resumed run or an answered batch ends, it writes `digest.md` in the run folder from the transcripts, with no agent: per session, identical tool calls repeated, commands that failed or weren't found, edit-run-fail loops on one file (three in a row without a passing run), time and tokens per stage (the skill last invoked; times from the batch's journal), and the skills invoked against those expected (the next-batch role's for planning; `build`'s steps, `implement-and-review` and the pack's roles for a batch, with close under `open-pr`). `factory retro` starts from it.

`factory readiness [--quick]` reports what the project lacks for agents to build good code, most limiting first, one line each with its fix, and always exits 0: no run contract, no tests, a failing or slow `check`, check not running the tests, a linter, a typecheck or a format check, no CI running check, no devcontainer, no ruleset on the default branch, no coverage role or low coverage, a slow test one, no end-to-end tests for a UI, no `CODING_STANDARDS.md` or `GLOSSARY.md`. Beside them it counts the tests by kind and names the external quality tools configured. It runs `check`, test one and the coverage command once each, and asks `gh` for the default branch's rules; `--quick` runs none of them.

`factory retro [<run>] [--agent <agent>]` retros a run (the latest by default) from what its agents did. It writes `retro.md` in the run folder: the digest with excerpts of the failed commands' output, and per batch its commits (the PR's, or those with before-PR results), its before-PR results per cycle, its impact label, the questions it stopped on with their answers, and its PR's comments, read with `gh api`, each marked as a person's, a review agent's (`factory review` in CI), an external tool's (another bot) or `babysit`'s. It starts with mechanical leads, each with its likely part: a before-PR finding in two batches or more (the project: a lint rule or standard), a command not found in two batches (the project), a person's or external tool's PR comment (the backbone, when no before-PR finding had it) and an answered question (the pack). Then it runs the `retro` override on it in a headless session of your agent, chosen as for `factory review`, allowed to write and run commands; the override looks for findings that recur across batches, findings the reviews missed, review findings the person dismissed and questions the spec should have answered, files each pack, factory and backbone finding as a `needs-triage` issue (or prints it to paste), and lists the project's with where each goes. It exits with the agent's exit code.

## Session hooks

Where an agent has session hooks, its adapter runs `factory doctor --session-start` at the start of a session, at the release `factory.yaml` pins. That prints nothing when every rule passes; otherwise it prints the failing and warning lines as JSON (`systemMessage` for the person, `hookSpecificOutput.additionalContext` for the agent) and still exits 0, so the session always starts. CI is the enforcement. The adapters live in `adapters/<agent>/`, outside the skill lint's folders, and `factory init` copies them into a project; `example/` holds the copies:

- **Claude Code**: `adapters/claude-code/settings.json`, a `SessionStart` hook in the project's shared `.claude/settings.json`.
- **Codex**: `adapters/codex/hooks.json`, a `SessionStart` hook in `.codex/hooks.json`. Codex runs it only once each person has trusted it with `/hooks`, and again after it changes.
- **OpenCode**: `adapters/opencode/factory-doctor.ts`, a plugin in `.opencode/plugins/` that shows the lines as a toast when a session is created.
- **Pi**: `adapters/pi/factory-doctor.ts`, an extension in `.pi/extensions/` that shows them as a notification at session start. Pi loads it only once the person trusts the project.

## CI

Each project copies the workflow template, `templates/factory.yml`, to `.github/workflows/factory.yml` and never edits it ([ADR 0002](adr/0002-ci-from-a-copied-workflow-template.md)). Its required job, `factory`, fetches this repo at the release `factory.yaml` pins, with `npx --allow-git=root`, then runs `factory doctor`, restores the skills with `npx skills@1.9.0 install --frozen-lockfile --agent <the manifest's agents>` (which fails when a restored skill differs from its hash in the lock, and links the skills only into the listed agents' folders, not every agent the skills CLI detects), and runs the run contract's `check`. It needs no agent, no API key and no secret.

Its second job, `review`, is advisory: on a pull request it installs the manifest's first agent, restores the skills the same way, and runs `factory review security` and `factory review code-review`, each posting its report as a PR comment. It runs on the repo secret `ANTHROPIC_API_KEY` or `OPENAI_API_KEY`, and skips the reviews without the one its agent needs. The ruleset doesn't require it, and a failing verdict doesn't fail it, so it never blocks a merge. The agent CLI it installs isn't pinned yet.

To set it up in a project, add a ruleset on the default branch that requires the `factory` status check and requires branches to be up to date before merging, with no bypass list. Then no PR merges around it, whoever wrote it.

`example/` holds a copy, for the sandbox repo.

## Upgrades

Upgrades are PRs. `factory upgrade`, run from the newer release (`npx --package=git+https://github.com/lordalisat/software-factory.git#v<version> factory upgrade`), moves the manifest's `factory:` release, the skills lock and both workflow copies together: it removes skills the new release no longer pins (but not the project's own, under the manifest's `skills`), installs every pin again with the skills CLI, rewrites each listed agent's adapter and the devcontainer restore, runs the pack's setup step, and ends with the doctor. It writes the PR's body to `.factory/upgrade-pr.md`: the move, the section of `UPGRADING.md` for each release it crosses, and the doctor's failures when there are any. It refuses to move a project to an older release.

Each project also copies `templates/factory-upgrade.yml`, the scheduled workflow. Each weekday it compares the newest `vX.Y.Z` tag of this repo with the one `factory.yaml` pins; when they differ and no `factory-upgrade/<tag>` branch exists, it runs `factory upgrade` from that tag and opens the change as a PR with that body. An upstream pin bump is a release, so it arrives the same way. It needs a `FACTORY_UPGRADE_TOKEN` secret (Contents and Pull requests, read and write, on the project) so the PR it opens starts the required checks; without one it opens the PR with GitHub's own token and asks a person to close and reopen it.

Releases follow semver. `UPGRADING.md` has a section for every major version, and for any other release a project must change something for. Before a release, each supported agent takes one small change through `build` and `open-pr` to a PR in a scratch repo, and `RELEASE-NOTES.md` records the result per agent; a supported agent that failed blocks the release, or leaves the list with a note. `RELEASING.md` says how, with `scripts/agent-trial.js`. A project may pin a release candidate (`X.Y.Z-rc.N`), as the trial's scratch repo does; it comes after the release before it and before its own.

## Pinned skills

`pins.yaml` lists the upstream skills this release pins for the backbone and the factory, and each pack template lists its own; each pin has a part (`backbone`, `factory` or the pack's name), source and commit. An override's upstream copy has the override's `upstream-` name and the upstream `skill` it comes from ([ADR 0001](adr/0001-upstream-skills-with-wrapping-overrides.md)). Moving a pin is a release.

The owned skills (`skills/` and each pack's `skills/`) are pinned too: a project locks them from this repo at the release's tag (`lordalisat/software-factory@v<version>`), and the doctor checks each lock entry's hash against the release's own folder. Changing an owned skill changes `example/skills-lock.json`'s hash for it, so `./check` fails until the example's lock is updated: `node scripts/lock-owned.js` rewrites the example's owned entries from the release's folders, new owned skills included.

A project doesn't commit its installed skills: the contents of `.agents/skills/` and `.claude/skills/` are gitignored (`.agents/skills/*`, `.claude/skills/*`, so a project can commit a skill of its own there by re-including it, as `!.claude/skills/<name>/`), and the skills CLI (pinned at 1.9.0, since `install` is still experimental) restores them from the lock. The devcontainer's post-create step runs `npx --yes skills@1.9.0 install --frozen-lockfile --agent <the manifest's agents>` (init adds it to `postCreateCommand`, or to the script in the repo that names), so opening it is enough; CI runs the same restore, frozen.

## Pack templates

Each pack lives under `packs/<name>/` ([ADR 0005](adr/0005-packs-fill-the-factorys-roles.md)). Its `pack.yaml` is all the backbone reads: the pack's pins, the skill that fills each role (`next-batch`, `implement`, `close`, optional `spec-check`), its `setup` step and `setup-check` as commands relative to the pack's folder, run from the project's root, and optional `questions`, what `factory init` asks at a terminal for the setup step: each a map of the `flag` it fills, its `choices`, its `default` (one of them) and a one-line `about`. The doctor's pack roles rule reports malformed questions. The setup check exits non-zero on failure and prints each problem on a line, with its fix on the next line after `fix:`. Skills the pack owns are the folders under its `skills/`. No backbone code imports from `packs/` or names a pack.

The **Pocock pack** (`packs/pocock/`) fills next batch with its own `batch`, implement with its own `implement`, and close with its own `close-batch`. Its `implement` is an override of the upstream one, pinned as `upstream-implement` ([ADR 0001](adr/0001-upstream-skills-with-wrapping-overrides.md)): it builds test-first and commits as that does, but leaves the review to the before-PR checkpoint that `implement-and-review` runs next. `close-batch` marks markdown tickets `resolved` and returns their paths, or returns `Closes #N` for GitHub issues without changing files. Its setup step, `setup.js [--tracker markdown|github]`, which init asks about as its `tracker` question, writes `docs/agents/issue-tracker.md` (with the wayfinding operations) and `docs/agents/triage-labels.md`, keeping any the project already has; its setup check checks they're there.

## Owned skills

The backbone's and the factory's own skills live in `skills/<name>/`, one folder each, written for any agent. Packs keep theirs under `packs/<name>/`.

- **`spec-review`**: the spec-ready checkpoint. Given a spec's path, a reviewer in a fresh context judges whether it's ready to build from: testable acceptance criteria, no open questions, nothing against the glossary or the ADRs. It answers pass or fail with findings. The reviewer's brief is `REVIEW.md`, so it starts from only the spec and its rules.
- **`security-review`**: the before-PR checkpoint's review of a branch's diff for injection, leaked secrets, broken access and unsafe handling, each finding at a file and line.
- **`code-review`**: an override ([ADR 0001](adr/0001-upstream-skills-with-wrapping-overrides.md)). It takes the spec's path and runs `upstream-code-review` with it, so the Spec axis reviews against the spec it's given. Without a spec only the Standards axis runs. The brief for `factory review code-review` is the quoted section at the end of its `SKILL.md`.
- **`experience-review`**: the before-PR checkpoint's review of a UI change in the running app. A reviewer in a fresh context serves the app with `run.serve`, seeds each state with `run.seed`, and walks the screens the diff touches at every width in `run.ui` against a UX baseline, with screenshots and a colour-contrast check. Its brief is `REVIEW.md`. A project whose `run.ui` is `[]` has nothing to review.
- **`clean-up`**: leaves the workspace as the session found it: stops the app with `run.serve-stop` and removes the temporary files the session made, keeping the change.
- **`build`** (the factory's): takes a batch from a ready spec to its PR. It reads the roles with `factory roles` and refuses while a skill it uses is shadowed. It asks the pack's next-batch role for a batch and goes on once the person agrees (or takes a batch it's handed), runs the spec check if there is one and `spec-review`, and stops before any code when the spec isn't ready. It hands the batch to `implement-and-review`, then to `open-pr`.
- **`implement-and-review`** (the factory's): takes what to build, a batch's tickets or a list of fixes (checkpoint findings, failing checks with their cause, review-comment changes), and the spec's path. It reads the roles and refuses while a skill it uses is shadowed. It runs the pack's implement role, passing its questions to the person (in a run, ending with a `question:` line), then the before-PR checkpoint (the check, `code-review`, `experience-review` when the diff touches a UI, `security-review`), labels the PR's impact, and has the implement role fix the findings and reruns until it's clean, recording each cycle with `factory before-pr record`; after five cycles without a clean one it asks the person. With nothing to build it runs only the checkpoint. It runs `clean-up` when a review served the app.
- **`open-pr`** (the factory's): the one way finished work becomes a PR. It refuses while a skill it uses is shadowed or the doctor fails, and requires passing results from `factory before-pr show` for HEAD, running the checkpoint again through `implement-and-review` when the branch changed since. It runs the pack's close role with the batch it's handed (asking which tickets the PR closes when it has none), and carries the results over close's commit with `factory before-pr carry`. It writes the body from the repo's PR template (`templates/pull_request_template.md`, which init copies to `.github/pull_request_template.md`); its `open.js` takes the results as `factory before-pr show --json` prints them, so the CLI alone owns their format, and fills `## Evidence` with them and `## Batch` with a `Spec:` line and close's closing lines, copied as they are, then opens the PR with `gh`. It never rebases or brings the branch up to date, and hands on to `babysit`.
- **`babysit`** (the factory's): watches one PR until it's merged, closed or idle. Its `pr.js status` lists what a pass must handle: failing checks (CI's and external tools' such as SonarQube alike), how far the branch is behind its base, and every comment or review nobody has handled (people's and review tools' such as CodeRabbit alike), then says act, wait or stop. A pass merges the base branch in when it's behind (never rebasing), has `implement-and-review` fix failing checks and make the changes comments ask for concretely, until the before-PR checkpoint is clean, pushes, and updates the PR's evidence with `open-pr`'s `open.js --edit`. It replies to each comment it handled with `pr.js reply`, whose mark keeps later passes from handling it again. It asks the person before acting on a comment about the design, the spec or the scope, or one it disagrees with. It never merges, force-pushes, resolves someone else's thread or dismisses a review. It loops where the agent can wait, and otherwise, or when told, makes one pass and exits, which is how `factory run` starts it per event.
- **`retro`**: the override of the upstream `retro` ([ADR 0001](adr/0001-upstream-skills-with-wrapping-overrides.md)). It runs `upstream-retro`, then names each finding's part and where it goes: the project's own standards, checks or scripts, or, for the pack, the factory or the backbone, a `needs-triage` issue on this repo ([`CONTRIBUTING.md`](../CONTRIBUTING.md)). Its `finding.js` opens that issue with `gh`, or prints it ready to paste where `gh` can't.

## The manifest

`factory.yaml` at a project's root holds the release, the pack, the run contract, the project's supported agents, its own skills and its accepted exceptions:

```yaml
factory: 0.1.0 # the release this project pins

pack: pocock # how this project writes its specs; its version comes with the release

run: # the run contract: one command per role
  check: ./check # everything a PR must pass, as CI runs it
  serve: ./serve # the app or service on a throwaway database; a CLI or a library leaves it out
  serve-stop: ./serve stop
  seed: ./seed # optional: data in every state a screen can show
  test-one: ./check --one # a single test file or name
  ui: [390, 1280] # the widths the UI is reviewed at, or [] when there is no UI
  coverage: # optional: the tests with coverage
    command: ./coverage
    report: coverage/lcov.info # the lcov or Cobertura report it writes

agents: [claude-code, codex, opencode, pi]

skills: [ui-sdk] # optional: the project's own skills in skills-lock.json, which the release doesn't pin

exceptions: # optional: rules this project is excused from; the list can only shrink
  - rule: run contract
    reason: the client's repo has no serve command yet
```

There's no pack binding. The spec's path is passed to each checkpoint and recorded in the PR, so no backbone code needs to know where a pack keeps its specs.

The **run contract** names one command per role, so no factory skill or command hard-codes `./check` or a port. In a repo we own, these are scripts from a stack template. In a client's repo, they map onto what's already there.

## Working on this repo

The **skill lint** (`scripts/lint-skills.js`) reads every Markdown file in `skills/`, `packs/` and `example/.agents/skills/`. It fails an owned skill that names one agent's tools (`AskUserQuestion`, "the Agent tool"), environment variables (`$CLAUDE_*`) or folders (`.claude/`), and prints the line and a neutral wording. On an upstream skill (one the release pins) it only warns. Files under an `adapters/` folder are exempt.

`./check` runs the lint (oxlint), the skill lint, the tests (`node:test`), then the doctor and the check on `example/`. It's what CI runs on every PR.

`example/` is a small project with a hand-written manifest, its run contract (`./check`, `./serve`, `./serve stop`, `./seed [empty|some|many]`, and `./coverage`, which writes `reports/lcov.info`), the Pocock pack's tracker docs, its skills lock, a devcontainer that restores the skills, and one page. Later work builds and tests against it.

```sh
npm ci
./check
```
