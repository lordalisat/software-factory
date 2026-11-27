# 20: `factory init` and `setup-factory` with the Pocock pack

**What to build:** On a fresh repo, `factory init` (and the `setup-factory` skill on top of it) writes the manifest, installs the pinned skills and the Pocock pack, runs the pack's setup step, prepares each listed agent's adapter, and adds the CI workflow, the PR template, the session hooks and the devcontainer restore, and gitignores `.factory/`, where runs keep their state. It proposes the ruleset and the token secret. Issue-tracker templates: local markdown and GitHub.

**Blocked by:** 06 (The Pocock pack template), 15 (Session hooks per agent), 18 (`open-pr`).

**Status:** ready-for-agent

- [ ] On a fresh repo with the Pocock pack, the doctor passes after init
- [ ] `/to-spec`, `build` and `open-pr` work there (A5)
- [ ] Claude Code sees the skills when it's listed, even though the repo had no Claude Code folder before
- [ ] The ruleset and token secret are proposed, not applied silently
- [ ] `.factory/` is gitignored

## Comments

- 2026-11-26: Re-cut after ADR 0005. `build` replaces `batch` and `implement` as the entry point.
- 2026-11-27: Init gitignores `.factory/`, for run state (ADR 0006, spec decision 25).
