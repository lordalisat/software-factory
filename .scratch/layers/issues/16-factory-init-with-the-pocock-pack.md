# 16: `factory init` / `setup-factory` with the Pocock pack

**What to build:** On a fresh repo, `factory init` (and the `setup-factory` skill on top of it) writes the manifest from the Pocock pack template, installs the pinned skills and pack, prepares each listed agent's adapter, adds the CI workflow, the PR template, the session hooks and the devcontainer restore, and proposes the ruleset and the token secret. Issue-tracker templates: local markdown and GitHub.

**Blocked by:** 14 (The `ship` skill), 15 (Session hooks per agent).

**Status:** ready-for-agent

- [ ] On a fresh repo with the Pocock pack, the doctor passes after init
- [ ] `/to-spec`, `/implement` and `ship` work there (A5)
- [ ] Claude Code sees the skills when it's listed, even though the repo had no Claude Code folder before
- [ ] The ruleset and token secret are proposed, not applied silently
