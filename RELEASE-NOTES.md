# Release notes

What each release changed, newest first. Before a release, `node scripts/agent-trial.js run` records each supported agent's trial under its section, and `node scripts/agent-trial.js verdict` must pass. See `RELEASING.md`. What a project must change for a release is in `UPGRADING.md`.

## v0.2.0

The backbone, the factory and the Pocock pack: `factory init`, `upgrade`, `readiness`, the owned skills, and unattended runs (`factory run`, `answer`, `retro`).

### Changes

- The Pocock pack's `implement` looks before it hands off: when `run.ui` lists widths and the work changes what a user sees, it serves the app, opens each touched screen at each width in a browser it can drive, fixes what's visibly broken, and stops the app. Its summary names the screens it looked at.
- A change that adds a state a screen can show adds data in that state to `run.seed` in the same batch: the Pocock pack's `implement` does it, and `experience-review` makes a seed missing a state the diff adds a hard finding. Other states the seed lacks stay gaps.
- The before-PR checkpoint runs a changed build environment (`.devcontainer/`, a Dockerfile or compose file, a run contract command's script, `.github/workflows/`) and records each command's exit code and output's tail under a new `## Environment` section, or why there was nothing to run. A failure fails the checkpoint; `factory before-pr record` requires the section, and `show --json` hands it on as `environment`.
- `factory dev <command>…` runs a command in the project's devcontainer, from the main checkout or a worktree (in the main checkout's container, in the worktree's folder), handling rootless Podman. The .NET + React stack template ships `./dev`, and its `./check`, `./serve` and `./seed` run through it on the host. The AGENTS.md template says to run toolchain commands through it.
- The `factory` CI job runs the run contract's `check` in the project's devcontainer (`devcontainers/ci`), so it has the toolchain `check` needs; only a project with no devcontainer runs it on the bare runner, and `factory readiness` says so.
- `factory init` and `upgrade` gitignore `.claude/worktrees/`, where Claude Code makes worktrees, when `claude-code` is listed.
- The Pocock pack's setup step also writes `docs/agents/domain.md`, how the engineering skills read `GLOSSARY.md`, `GLOSSARY-MAP.md` and `docs/adr/`, use the glossary's vocabulary and flag ADR conflicts: single-context by default, or `--domain multi`, which init asks about. It keeps one the project has, and adds a "Domain docs" pointer under `## Agent skills` in AGENTS.md when it lacks one. Its setup check requires the doc.
- The Claude Code adapter adds `.claude/agents/reviewer.md`, a lean `reviewer` agent: it reads and runs (Read, Grep, Glob, Bash) and can't edit. The review skills start their sub-agents as it where the agent supports agent types, instead of as general-purpose agents. init and upgrade stop on a project's own file of that name unless it's identical; the doctor's new **agent files** rule checks it's the release's.
- `factory readiness` reports a default-branch ruleset that doesn't require the `factory` status check, gives test one an argument it can take (a .NET test filter or a web test file for the .NET + React template's `./check --one`, a file only when the runner or its usage takes files, else it isn't timed), and counts `WebApplicationFactory` tests as integration.
- The serving registry: `run.serve` may record what it started in the main checkout's `.factory/serving/<id>.json`, and `factory clean-up` stops what an entry lists once its checkout is gone (`-n` lists it). The .NET + React template's `./serve` and `example/`'s record theirs; `factory dev` tells the command the main checkout's path and its container (`FACTORY_MAIN_CHECKOUT`, `FACTORY_CONTAINER`).

### Agent trial

- claude-code: pending
- codex: pending
- opencode: pending
- pi: pending

## v0.1.0

The CLI skeleton and manifest validation.
