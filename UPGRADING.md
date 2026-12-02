# Upgrading

What a project must change when it moves to a release, newest last. `factory upgrade` copies the section of each release it crosses into the upgrade PR's body.

Releases follow semver. Every major version has a section here, and so does any other release a project must change something for; a release that needs nothing from a project has none. A section is headed with the release's tag, such as `## v1.0.0`, and says what to change and how to check it.

The skills, the lock, the CI workflows and the agents' adapters need no section: `factory upgrade` moves them itself.

## v0.2.0

- `.gitignore`: upgrade adds `.claude/worktrees/` when `claude-code` is listed, so a line ignoring it by hand can go. A line ignoring an in-repo folder for experience-review's screenshots (such as `/.scratch/experience-review/`) can go too: experience-review keeps them in a temporary folder outside the repo.
- `.github/workflows/`: the `factory` job now runs `check` in the devcontainer, so a workflow of the project's own that runs the check again (setting up the toolchain itself) can go. Make the ruleset require the `factory` job alone, then delete the workflow.
- A `./dev` of the project's own that runs commands in the devcontainer (from a worktree, in the main checkout's container) can go: use `factory dev <command>`, or the .NET + React stack template's `./dev`, which runs it at the pinned release. Where `./check`, `./serve` or `./seed` re-exec themselves through the old script, point them at the new one.
