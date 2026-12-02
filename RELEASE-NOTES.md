# Release notes

What each release changed, newest first. Before a release, `node scripts/agent-trial.js run` records each supported agent's trial under its section, and `node scripts/agent-trial.js verdict` must pass. See `RELEASING.md`. What a project must change for a release is in `UPGRADING.md`.

## v0.2.0

The backbone, the factory and the Pocock pack: `factory init`, `upgrade`, `readiness`, the owned skills, and unattended runs (`factory run`, `answer`, `retro`).

### Changes

- The Pocock pack's `implement` looks before it hands off: when `run.ui` lists widths and the work changes what a user sees, it serves the app, opens each touched screen at each width in a browser it can drive, fixes what's visibly broken, and stops the app. Its summary names the screens it looked at.
- A change that adds a state a screen can show adds data in that state to `run.seed` in the same batch: the Pocock pack's `implement` does it, and `experience-review` makes a seed missing a state the diff adds a hard finding. Other states the seed lacks stay gaps.
- The before-PR checkpoint runs a changed build environment (`.devcontainer/`, a Dockerfile or compose file, a run contract command's script, `.github/workflows/`) and records each command's exit code and output's tail under a new `## Environment` section, or why there was nothing to run. A failure fails the checkpoint; `factory before-pr record` requires the section, and `show --json` hands it on as `environment`.

### Agent trial

- claude-code: pending
- codex: pending
- opencode: pending
- pi: pending

## v0.1.0

The CLI skeleton and manifest validation.
