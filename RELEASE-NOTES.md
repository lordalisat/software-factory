# Release notes

What each release changed, newest first. Before a release, `node scripts/agent-trial.js run` records each supported agent's trial under its section, and `node scripts/agent-trial.js verdict` must pass. See `RELEASING.md`. What a project must change for a release is in `UPGRADING.md`.

## v0.2.0

The backbone, the factory and the Pocock pack: `factory init`, `upgrade`, `readiness`, the owned skills, and unattended runs (`factory run`, `answer`, `retro`).

### Changes

- The Pocock pack's setup step also writes `docs/agents/domain.md`, how the engineering skills read `GLOSSARY.md`, `GLOSSARY-MAP.md` and `docs/adr/`, use the glossary's vocabulary and flag ADR conflicts: single-context by default, or `--domain multi`, which init asks about. It keeps one the project has, and adds a "Domain docs" pointer under `## Agent skills` in AGENTS.md when it lacks one. Its setup check requires the doc.
- The Claude Code adapter adds `.claude/agents/reviewer.md`, a lean `reviewer` agent: it reads and runs (Read, Grep, Glob, Bash) and can't edit. The review skills start their sub-agents as it where the agent supports agent types, instead of as general-purpose agents. init and upgrade stop on a project's own file of that name unless it's identical; the doctor's new **agent files** rule checks it's the release's.

### Agent trial

- claude-code: pending
- codex: pending
- opencode: pending
- pi: pending

## v0.1.0

The CLI skeleton and manifest validation.
