# Adopting the factory in an existing project

This guide takes a project that has no factory to one where `factory doctor` passes, CI requires the `factory` check on the default branch, and a batch goes from a ready spec to a PR through `build` and `open-pr`. Follow it from inside the project, on a branch of its own. The adoption is the project owner's: it changes the project's repo and settings, not this one.

Chores is the worked example throughout: the project this process was first used on, whose run commands are `./check`, `./serve` and `./seed`. Each paragraph about Chores is an example; do the same with your project's own commands and files.

Terms are defined in [`GLOSSARY.md`](../GLOSSARY.md). [`reference.md`](reference.md) describes each command and rule in full.

## 1. Before you start

You need:

- **Node 22 or later**, and `gh` signed in with admin access to the project's repo, for the upgrade token secret and the ruleset.
- **Optionally, the upgrade token**: a fine-grained GitHub token for the scheduled upgrade PR (step 5).
- **The agents to list**: the supported agents people use on this project, from `claude-code`, `codex`, `opencode` and `pi`. List only agents whose trial passed for the release you pin, in that release's section of [`RELEASE-NOTES.md`](../RELEASE-NOTES.md). List `claude-code` if you want unattended runs (`factory run`), which are Claude Code only.

Run the CLI at the release you pin. Every `factory` below means:

```sh
factory() { npx -y --allow-git=root 'github:lordalisat/software-factory#v0.2.0-rc.3' "$@"; }
```

Replace `v0.2.0-rc.3` with the latest release tag (`git ls-remote --tags https://github.com/lordalisat/software-factory`).

Under a sandbox that lets git write only inside the project, `npx` can't fetch the CLI from git (it exits 128 before the factory runs). Fetch the tag's tarball instead, and run the CLI from it:

```sh
mkdir -p ~/factory-cli && curl -sL https://github.com/lordalisat/software-factory/archive/refs/tags/v0.2.0-rc.3.tar.gz | tar -xz -C ~/factory-cli --strip-components 1
(cd ~/factory-cli && npm ci)
factory() { node ~/factory-cli/bin/factory.js "$@"; }
```

The skills CLI that init and upgrade run keeps its temp files, the skills' repos it clones, in the project's gitignored `.factory/tmp`, so it works under that sandbox too.

## 2. Run `factory init`

From the project's root, on a new branch:

```sh
factory init
```

At a terminal, it asks for each choice no flag made, then shows them with the command that makes them without asking, and asks to go on; it writes nothing until you say yes:

- **the agents** you use, from `claude-code`, `codex`, `opencode` and `pi`, ticking each whose program is on your PATH;
- **the pack**, how the project writes its specs, only when the release has more than one; v1 has only `pocock`;
- **the pack's setup questions**: the Pocock pack keeps its issues as markdown files in the repo (`markdown`, the default) or as GitHub issues (`github`).

To script it, or from an agent or CI, pass the choices as flags; away from a terminal it asks nothing, and takes the only pack, all four agents and the pack's defaults for what's missing:

```sh
factory init --pack pocock --agents claude-code,codex,opencode,pi -- --tracker markdown
```

After `--` come the pack's setup options.

It writes, and keeps any of these the project already has:

- `factory.yaml`, the manifest: the release, the pack, the run contract with a default per role, and the agents;
- `skills-lock.json`, and the pinned skills installed under `.agents/skills/` (and linked into `.claude/skills/` for Claude Code), each pinned skill gitignored by name in both folders, in a block between marker comments that upgrade rewrites (replacing the `.agents/skills/` and `.claude/skills/` lines earlier releases wrote), with `.factory/`, where runs and before-PR results live, and, when `claude-code` is listed, `.claude/worktrees/`, where Claude Code makes worktrees and `factory clean-up` sweeps them. Anything else in those folders, a skill of the project's own, is tracked;
- `AGENTS.md`, saying to build with `build` and finish with `open-pr` (appended to an existing `AGENTS.md` that doesn't mention `open-pr`), and for Claude Code a one-line `CLAUDE.md` that imports it;
- each listed agent's adapter, the session hook that runs the doctor: `.claude/settings.json`, `.codex/hooks.json`, `.opencode/plugins/factory-doctor.ts` and `.pi/extensions/factory-doctor.ts`, merged into the JSON files the project has;
- `.github/workflows/factory.yml` and `.github/workflows/factory-upgrade.yml`, copies of the release's workflow templates, never to be edited;
- `.github/pull_request_template.md`;
- the skills restore in `.devcontainer/devcontainer.json`'s `postCreateCommand`, creating the file if there's none, or at the end of the script it runs when the step is a script in the repo, such as `.devcontainer/post-create.sh`;
- the pack's own docs: for Pocock, `docs/agents/issue-tracker.md`, `docs/agents/triage-labels.md` and `docs/agents/domain.md`.

It then prints the commands for the upgrade token secret and the ruleset, without running them, and ends with the doctor. It's safe to run again.

If the project commits a skill of its own under `.claude/skills/` or `.agents/skills/` with the name of one the release pins, such as `clean-up`, init stops before writing anything and names it: rename the project's skill, its folder and the `name:` in its `SKILL.md`, then run init again.

To add a skill of the project's own, either commit its folder under `.agents/skills/<name>/`, which every agent reads (init and upgrade link it into `.claude/skills/<name>` for Claude Code; commit that link too), or pin a third-party one into the lock with `npx skills@1.9.0 add <source> --skill <name>`. The factory leaves both alone: the doctor checks only the release's own pins, and `factory upgrade` removes only skills an earlier release pinned. Neither needs a line in `factory.yaml` or `.gitignore`.

Instead of running it yourself, you can let your agent do this and steps 3 to 5: init installs the `setup-factory` skill, so once it has run, ask the agent to set up the factory. The skill asks for the release, pack, agents and tracker, reruns init, fits the run contract with you, and applies the secret and the ruleset only when you say yes.

For example, Chores already keeps its specs and tickets as markdown under `.scratch/`, so it uses `--tracker markdown` and keeps its own `docs/agents/issue-tracker.md`. Its existing `AGENTS.md` listed the steps before a PR; init prints a note when it appends to an existing `AGENTS.md`, so after init, remove that checklist and leave the line saying to finish with `open-pr`.

## 3. Map the project's commands onto the run contract

The manifest's `run` section names one command per role, so no skill hard-codes a script. Init wrote a default for each: a script in the project's root named after the role. Point each at what the project really runs:

- `check`: everything a PR must pass, as CI runs it;
- `serve` and `serve-stop`: the app on a throwaway database, and stopping it; a project with nothing to serve, such as a CLI or a library, leaves both out. `serve-stop` stops what `serve` started *from the checkout it runs in*, and nothing else, and exits 0 when nothing is serving: `factory clean-up` runs it in each merged worktree before removing it, and never stops a process itself. So `serve` must be stoppable that way: it tags what it starts with the checkout (for example, Chores puts `CHORES_SERVE=<checkout path>` in the environment), or keeps its PIDs or state under the checkout;
- `seed` (optional): `seed <state>` loads a named state a screen can show (one is `empty`) into what `serve` started, and `seed` alone lists the states, one per line. `serve` itself starts with no data, and prints `url: <the app's URL>` and, when the app has sign-in, `login: <how to sign in>`;
- `test-one`: a single test file or test name;
- `ui`: the widths the UI is reviewed at, or `[]` when there's no UI;
- `coverage` (optional): a command that runs the tests with coverage, and the lcov or Cobertura report it writes.

For a role the project has no command for, write a small script, or, only when it really can't have one yet, add an accepted exception with a reason. The adoption PR sets the starting list: once it's merged, the list can only shrink.

For example, Chores maps its own scripts:

```yaml
run:
  check: ./check
  serve: ./serve
  serve-stop: ./serve stop # in the Chores example, if ./serve has no stop, add one
  seed: ./seed
  test-one: ./check --one # in the Chores example, whatever runs one test file
  ui: [390, 1280]
```

Init warns when it wrote the default `test-one: ./check --one` and `./check` doesn't mention `--one`. Run `factory doctor` until its `run contract` rule passes. The doctor checks the commands exist and are executable; it runs none of them.

## 4. Run `factory readiness` and act on what it finds

```sh
factory readiness
```

It reports what the project lacks for agents to build good code, most limiting first, one line each with a fix. It runs `check`, `test-one` and `coverage` once each to time them and read the coverage, and asks `gh` for the default branch's ruleset; `--quick` runs none of them. It always exits 0: nothing here blocks the adoption, but every finding makes agents' work worse.

Act on the findings you can now, and note the rest as tickets. The common ones:

- **no devcontainer**: add `.devcontainer/devcontainer.json` with the toolchain `check` needs. `factory run` builds every batch in it, CI runs `check` in it, and init has already put the skills restore in it.
- **check runs no tests, linter, typecheck or format check**: run them from `check`.
- **no coverage role**: add `run.coverage` (step 3), so readiness and the PR's impact label know what the tests cover.
- **no CI runs check** and **no ruleset**: steps 5 and 6 fix these.
- **no `CODING_STANDARDS.md` or `GLOSSARY.md`**: code review and naming lean on them.

For example, on Chores, readiness would name the devcontainer and coverage if they're missing; adding them is the project's own work, done before or after this adoption.

## 5. Propose the CI workflow and the ruleset, and apply them

The CI workflows are already in the branch (step 2). Their required job, `factory`, runs the doctor, restores the skills frozen to the lock, and runs `check` in the project's devcontainer (on the bare runner when it has none). A workflow of the project's own that runs its check can go: the ruleset requires the `factory` job alone. The advisory `review` job posts security and code reviews on each PR when the repo has `ANTHROPIC_API_KEY` or `OPENAI_API_KEY`; it never blocks a merge.

Apply what init printed, in this order:

1. **The upgrade token** (optional): a fine-grained token on this project with read and write access to Contents and Pull requests, so the scheduled upgrade PR starts its checks. Without it, allow GitHub Actions to create pull requests in the repo's settings, and close and reopen each upgrade PR.

   ```sh
   gh secret set FACTORY_UPGRADE_TOKEN
   ```

2. Commit the setup and open its PR the way the project opens PRs today (`open-pr` needs a batch, and setup isn't one). Wait for its `factory` job to pass.

3. **The ruleset**, once the `factory` job has passed once, so a mistake in the setup can't lock the branch: run the `gh api --method POST repos/{owner}/{repo}/rulesets` command init printed. It requires the `factory` check on the default branch and branches up to date before merging, with no bypass list. Then merge the setup PR.

## 6. Check the result

- **The doctor passes**: `factory doctor` prints `✓` on every line, on the default branch after the merge, in a fresh clone too.
- **A PR with a failing `check` can't merge**: on a throwaway branch, make `check` fail (for example, in Chores, add `exit 1` near the top of `./check`), push it and open a PR. Once the `factory` job fails, `gh pr view --json mergeStateStatus` says `BLOCKED` and `gh pr merge` refuses. Close the PR and delete the branch.
- **A batch goes through `build` and `open-pr`**: write a small spec, as the pack writes them (for Pocock, `to-spec` then `to-tickets`), then ask the agent to use the `build` skill on it. It plans a batch, implements it, runs the before-PR checkpoint, and finishes with the `open-pr` skill, which opens the PR with its evidence. For example, in Chores, a spec under `.scratch/` for one small change, such as a label on an existing screen, is enough.

## 7. Remove the personal skills

Skills this repo now provides belong to the project, at the version its lock pins. A personal skill with the same name shadows the project's: Claude Code prefers the personal one, silently. So `build` and `open-pr` refuse while a skill they use is shadowed, and the doctor warns.

1. See which personal skills shadow the project's:

   ```sh
   factory doctor
   ```

   Each shadowed skill prints a `! shadowing` line naming the folder: `~/.claude/skills`, `~/.agents/skills`, `~/.config/opencode/skills` or `~/.pi/agent/skills`. `factory find-shadowed <skill>...` asks about particular ones.

2. Move each named skill out of its personal folder. Move, rather than delete, while another project still relies on it:

   ```sh
   mkdir -p ~/skills-moved && mv ~/.claude/skills/<skill> ~/skills-moved/
   ```

3. Move the personal `pr` skill out the same way. The doctor doesn't name it, as no project pins a skill called `pr`, but `open-pr` replaces it, and an agent finding both may take the old one.

4. Run `factory doctor` again, and confirm the `shadowing` line is `✓`.

For example, for Chores, the skills its process used live in its author's `~/.agents/skills` and `~/.claude/skills`, `pr` among them: each one the doctor names moves out, and `pr` with them.

## Afterwards

- **Upgrades** arrive as PRs: each weekday the scheduled workflow opens one when a newer release exists. Merge it once its checks pass. `factory upgrade` does the same by hand.
- **Findings** about the factory itself, from the project's retros, go to this repo as issues; see [`CONTRIBUTING.md`](../CONTRIBUTING.md).

## Trying an unreleased fix

To try a fix from a branch of this repo on the project before it's released, pin the project to the branch's commit, on a branch of the project. With `<sha>` the full sha of the commit (`git ls-remote https://github.com/lordalisat/software-factory <branch>`):

```sh
npx -y --allow-git=root 'github:lordalisat/software-factory#<sha>' upgrade --ref <sha>
```

Give the same sha twice: `--ref` tells the CLI the commit it runs from. It writes `factory: "<sha>"` (quoted, so YAML reads it as text) and locks the owned skills at that commit, so CI, the session hooks and the skills run the factory from it. Push the branch and open its PR to see CI pass. A project without the factory yet runs `init --ref <sha>` the same way. Once the fix is released, the scheduled upgrade workflow opens a PR that moves the project back to the newest release.
