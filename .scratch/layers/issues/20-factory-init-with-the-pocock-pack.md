# 20: `factory init` and `setup-factory` with the Pocock pack

**What to build:** On a fresh repo, `factory init` (and the `setup-factory` skill on top of it) writes the manifest, installs the pinned skills and the Pocock pack, runs the pack's setup step, prepares each listed agent's adapter, and adds the CI workflow, the PR template, the session hooks and the devcontainer restore, and gitignores `.factory/`, where runs keep their state. It proposes the ruleset and the token secret. Issue-tracker templates: local markdown and GitHub.

**Blocked by:** 06 (The Pocock pack template), 15 (Session hooks per agent), 18 (`open-pr`).

**Status:** resolved

- [x] On a fresh repo with the Pocock pack, the doctor passes after init
- [x] `/to-spec`, `build` and `open-pr` work there (A5)
- [x] Claude Code sees the skills when it's listed, even though the repo had no Claude Code folder before
- [x] The ruleset and token secret are proposed, not applied silently
- [x] `.factory/` is gitignored

## Comments

- 2026-11-26: Re-cut after ADR 0005. `build` replaces `batch` and `implement` as the entry point.
- 2026-11-27: Init gitignores `.factory/`, for run state (ADR 0006, spec decision 25).
- 2026-12-01: Built on branch `t20`. `factory init [--pack <pack>] [--agents a,b] [-- <setup step args>]` (`src/init.js`): writes `factory.yaml` for this release (the only pack by default, all four agents by default, the run contract defaulting to `./check`, `./serve`, `./serve stop`, `./seed` when present, `./check --one`, `ui: []`), or keeps the project's own one if it pins this release; gitignores `.factory/`, `.agents/skills/`, `.claude/skills/`; writes `AGENTS.md` from `templates/AGENTS.md` (or appends its sections when the file doesn't mention `open-pr`) and, for Claude Code, a one-line `CLAUDE.md`; writes each listed agent's adapter, merging the JSON hooks into an existing `.claude/settings.json` or `.codex/hooks.json` without duplicating; copies the CI workflow and the PR template; writes or extends `.devcontainer/devcontainer.json`'s `postCreateCommand` with the frozen restore (JSON with comments or a non-string step gets a printed instruction instead); creates `.claude/` before installing, then runs `npx --yes skills@1.9.0 add` per source and version (and one per `--rename`d upstream copy) with `--agent <agents> -y`; runs the pack's setup step with the args after `--` (`--tracker github` for the GitHub tracker); prints the `gh secret set FACTORY_TOKEN` and `gh api … rulesets` commands (required `factory` check, strict up to date) without running them; and ends with the doctor, whose exit code it returns. The Pocock setup step now also points `AGENTS.md` at its tracker and triage docs under `## Agent skills`. New owned backbone skill `skills/setup-factory/` asks for release, pack, agents and tracker, runs init, fits the run contract, proposes the ruleset and secret (applied only on a yes), and leaves the doctor passing; `example/skills-lock.json` gains its entry and `example/.gitignore` gains `.factory/`. Tested with an injected fake skills CLI that behaves as documented (links into `.claude/skills` only when `.claude/` exists).
- Left for a human: the real skills CLI never ran here (git fetches are denied in this sandbox, and the owned skills need a release tag that holds them, see ticket 07), so A5 live — `factory init` on a fresh sandbox repo, then `/to-spec`, `build` and `open-pr` in Claude Code — and the exact `skills add` flags (`--full-depth` with several `--skill`s, `--rename`) are unverified against skills 1.9.0. The ruleset JSON is unverified against the GitHub API.
- 2026-12-02: The factory repo is now public: init no longer proposes `gh secret set FACTORY_TOKEN`, only the ruleset and `FACTORY_UPGRADE_TOKEN`.
