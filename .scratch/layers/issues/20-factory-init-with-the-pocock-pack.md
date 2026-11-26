# 20: `factory init` and `setup-factory` with the Pocock pack

**What to build:** On a fresh repo, `factory init` (and the `setup-factory` skill on top of it) writes the manifest, installs the pinned skills and the Pocock pack, runs the pack's setup step, prepares each listed agent's adapter, and adds the CI workflow, the PR template, the session hooks and the devcontainer restore. It proposes the ruleset and the token secret. Issue-tracker templates: local markdown and GitHub.

**Blocked by:** 06 (The Pocock pack template), 15 (Session hooks per agent), 18 (`open-pr`).

**Status:** ready-for-agent

- [ ] On a fresh repo with the Pocock pack, the doctor passes after init
- [ ] `/to-spec`, `batch`, `implement` and `open-pr` work there (A5)
- [ ] Claude Code sees the skills when it's listed, even though the repo had no Claude Code folder before
- [ ] The ruleset and token secret are proposed, not applied silently
