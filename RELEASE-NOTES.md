# Release notes

What each release changed, newest first. Before a release, `node scripts/agent-trial.js run` records each supported agent's trial under its section, and `node scripts/agent-trial.js verdict` must pass. See `RELEASING.md`. What a project must change for a release is in `UPGRADING.md`.

## v0.2.0

The backbone, the factory and the Pocock pack: `factory init`, `upgrade`, `readiness`, the owned skills, and unattended runs (`factory run`, `answer`, `retro`).

### Changes

- `factory dev <command>…` runs a command in the project's devcontainer, from the main checkout or a worktree (in the main checkout's container, in the worktree's folder), handling rootless Podman. The .NET + React stack template ships `./dev`, and its `./check`, `./serve` and `./seed` run through it on the host. The AGENTS.md template says to run toolchain commands through it.
- The `factory` CI job runs the run contract's `check` in the project's devcontainer (`devcontainers/ci`), so it has the toolchain `check` needs; only a project with no devcontainer runs it on the bare runner, and `factory readiness` says so.
- `factory init` and `upgrade` gitignore `.claude/worktrees/`, where Claude Code makes worktrees, when `claude-code` is listed.

### Agent trial

- claude-code: pending
- codex: pending
- opencode: pending
- pi: pending

## v0.1.0

The CLI skeleton and manifest validation.
