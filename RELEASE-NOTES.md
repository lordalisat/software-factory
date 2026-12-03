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
- `retro` and the Pocock pack's `implement` carry the upstream skills' steps themselves instead of wrapping `upstream-retro` and `upstream-implement`, which only a person may start; those two are no longer pinned. Pins only a person may start are marked `userOnly: true`, and the doctor's pack roles rule fails a role whose skill an agent may not start. The README names the skills that are the person's to run.
- `open-pr`'s `open.js` takes over the branch's open PR, such as the setup PR when the first batch is built on its branch: it fills that PR's body, and its title when given `--title`, instead of failing.
- The Pocock pack's `close-batch` ticks a resolved markdown ticket's acceptance checkboxes along with its `Status: resolved`.
- The run contract's `serve` starts the app with no data and prints `url:` and, with sign-in, `login:` lines; `seed <state>` loads a named state (one is `empty`), and `seed` alone lists the states. `experience-review` loads each state the touched screens need by name, `empty` included, and opens the app at its `url:`; the Pocock pack's `implement` adds a new state as a named seed state. The .NET + React stack template's `serve` and `seed`, and the example's, follow it.
- `experience-review` and the Pocock pack's `implement` check a browser they can drive is available before they look, naming `agent-browser` and how to install it when none is; `factory readiness` reports a missing one when `run.ui` lists widths.

- A quoted `factory:` pin (as `init --ref` writes a commit) works everywhere: `./dev` and the session hooks of each agent strip the quotes. The Claude Code and Codex hooks say so when the factory CLI itself can't run, and every session hook says when the session runs the factory from a commit rather than a release.
- `init` reads a `devcontainer.json` with comments and trailing commas; when it still can't add the skills restore, its note says why, and names the post-create script when there is one.
- `init` and the doctor no longer count a committed or staged pinned skill whose content equals the release's (such as `setup-factory` from the README's first step) as the project's own.
- `factory dev` reports a container runtime that doesn't answer with the runtime's own error, shows the devcontainer CLI's message when `up` fails, and with no command opens the container user's login shell.
- The .NET + React template's `./check`, `./serve` and `./seed` rerun in the devcontainer through one line, `. ./dev --rerun "$@"`.
- The CI workflow's `factory` job also runs on a push to the default branch; with no API key, the review job posts one "review skipped" comment, updated on reruns.
- `factory --version` (`-v`) prints the version; `factory clean-up` says "nothing to remove" when nothing qualifies. The README's first step sets `TMPDIR` for sandboxes that block the system temp folder.
- `factory readiness` reports a default-branch ruleset that doesn't require the `factory` status check, gives test one an argument it can take (a .NET test filter or a web test file for the .NET + React template's `./check --one`, a file only when the runner or its usage takes files, else it isn't timed), and counts `WebApplicationFactory` tests as integration.
- The serving registry: `run.serve` may record what it started in the main checkout's `.factory/serving/<id>.json`, and `factory clean-up` stops what an entry lists once its checkout is gone (`-n` lists it). The .NET + React template's `./serve` and `example/`'s record theirs; `factory dev` tells the command the main checkout's path and its container (`FACTORY_MAIN_CHECKOUT`, `FACTORY_CONTAINER`).

### Agent trial

- claude-code: pending
- codex: pending
- opencode: pending
- pi: pending

## v0.1.0

The CLI skeleton and manifest validation.
