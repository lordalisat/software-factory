# Agents

## Working here

`factory.yaml` is this project's manifest: the factory release it pins, its pack, the run contract (the commands that check, serve and seed it) and the agents it supports. Read it rather than guessing a command.

When the project has a devcontainer, run toolchain commands (builds, tests, package managers) in it, through `factory dev <command>`, or `./dev <command>` where the project has that script, which runs `factory dev` at the pinned release. From a worktree it runs in the main checkout's container, in the worktree's folder.

Build a spec's next batch with the `build` skill. Finish with `open-pr`: it opens the PR from the before-PR checkpoint's results.
