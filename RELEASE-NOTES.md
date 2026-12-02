# Release notes

What each release changed, newest first. Before a release, `node scripts/agent-trial.js run` records each supported agent's trial under its section, and `node scripts/agent-trial.js verdict` must pass. See `RELEASING.md`. What a project must change for a release is in `UPGRADING.md`.

## v0.2.0

The backbone, the factory and the Pocock pack: `factory init`, `upgrade`, `readiness`, the owned skills, and unattended runs (`factory run`, `answer`, `retro`).

### Changes

- The before-PR checkpoint runs a changed build environment (`.devcontainer/`, a Dockerfile or compose file, a run contract command's script, `.github/workflows/`) and records each command's exit code and output's tail under a new `## Environment` section, or why there was nothing to run. A failure fails the checkpoint; `factory before-pr record` requires the section, and `show --json` hands it on as `environment`.

### Agent trial

- claude-code: pending
- codex: pending
- opencode: pending
- pi: pending

## v0.1.0

The CLI skeleton and manifest validation.
