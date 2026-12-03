# Upgrading

What a project must change when it moves to a release, newest last. `factory upgrade` copies the section of each release it crosses into the upgrade PR's body.

Releases follow semver. Every major version has a section here, and so does any other release a project must change something for; a release that needs nothing from a project has none. A section is headed with the release's tag, such as `## v1.0.0`, and says what to change and how to check it.

The skills, the lock, the CI workflows and the agents' adapters need no section: `factory upgrade` moves them itself.

## v0.2.0

- A project rule that a change to the build environment must show output of it running (`devcontainer up`, `docker build`, a CI run) can go from its standards: the before-PR checkpoint's `## Environment` section does it now. Results recorded by an earlier release have no such section; `factory before-pr show` still reads them, and a PR opened on them says no environment run was recorded.
- Project rules that the implementer looks at each touched screen at the review widths before handing off, and that a change adding a state a screen can show adds it to the seed, can go from its standards and agent docs: the Pocock pack's `implement` and `experience-review` do both now.
- `.gitignore`: upgrade adds `.claude/worktrees/` when `claude-code` is listed, so a line ignoring it by hand can go. A line ignoring an in-repo folder for experience-review's screenshots (such as `/.scratch/experience-review/`) can go too: experience-review keeps them in a temporary folder outside the repo.
- `.github/workflows/`: the `factory` job now runs `check` in the devcontainer, so a workflow of the project's own that runs the check again (setting up the toolchain itself) can go. Make the ruleset require the `factory` job alone, then delete the workflow.
- A `./dev` of the project's own that runs commands in the devcontainer (from a worktree, in the main checkout's container) can go: use `factory dev <command>`, or the .NET + React stack template's `./dev`, which runs it at the pinned release. Where `./check`, `./serve` or `./seed` re-exec themselves through the old script, point them at the new one.
- **Domain docs** (Pocock pack): the setup check now requires `docs/agents/domain.md`. `factory upgrade` runs the setup step, which writes a single-context one and its "Domain docs" pointer in AGENTS.md, keeping a doc and a pointer you already have. A multi-context project whose doc the upgrade wrote replaces it with `node <the release>/packs/pocock/setup.js --domain multi` after deleting it. Check: `factory doctor` passes the pack setup rule.
- **Reviewer agent** (Claude Code): the factory now writes `.claude/agents/reviewer.md`. If the project commits its own file of that name, `factory upgrade` stops: rename yours (its file and the `name:` in it), or delete it if it was only there to make the review skills use a lean reviewer. A personal `~/.claude/agents/reviewer.md` kept for the same reason can go too, though the project's file takes precedence anyway. Check: `factory doctor` passes the agent files rule.
- `./serve`: a serve the .NET + React template scaffolded before this release records nothing in the serving registry, so `factory clean-up` can't stop what it started from a removed worktree; take the template's new `./serve` (its registry lines and the `rm` in `stop`), or record your own serve's PIDs as `docs/reference.md` describes.
