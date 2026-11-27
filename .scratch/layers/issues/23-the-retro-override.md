# 23: The `retro` override

**What to build:** Running `retro` runs the override, which calls `upstream-retro` and routes each finding to its part: the project's standards, checks or scripts; the pack template; or, for the pack, the factory or the backbone, a GitHub issue on this repo labelled `needs-triage` (see `CONTRIBUTING.md`).

**Blocked by:** 07 (Pinned skills in the example project), 09 (The skill lint).

**Status:** ready-for-agent

- [ ] Every finding names its part and where it goes (A9)
- [ ] A finding for the pack, the factory or the backbone opens a `needs-triage` issue on this repo with the project, the evidence, the part and a proposed change
- [ ] Where the agent can't open an issue, it prints the issue ready to paste
- [ ] "Run retro" invokes the override in each supported agent
- [ ] It passes the skill lint

## Comments

- 2026-11-27: Built `skills/retro/` as an owned backbone skill: it runs `upstream-retro` (or reads its `SKILL.md` where the agent lets only a person start it, since upstream sets `disable-model-invocation`), routes each finding to the project, pack, factory or backbone, and files the last three with `finding.js`, which opens a `needs-triage` issue on `lordalisat/software-factory` with `gh` or prints it ready to paste. Upstream `retro` exists at the pinned commit (`skills/engineering/retro/`). Left for the user: "run retro" reaching the override in Codex, OpenCode and Pi isn't tested here (only the name, the model-invocable frontmatter and the lock entry are); the agent matrix (24) covers it. The `needs-triage` label must exist on this repo, and GitHub may drop a label set by someone with only read access, so triage should also look at unlabelled issues.
