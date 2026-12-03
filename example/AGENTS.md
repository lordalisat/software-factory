# example

A small web app the factory is built and tried on.

`factory.yaml` is this project's manifest: the factory release it pins, its pack, the run contract (the commands that check, serve and seed it) and the agents it supports. Read it rather than guessing a command.

## Working here

Build a spec's next batch with the `build` skill. Finish with `open-pr`: it opens the PR from the before-PR checkpoint's results.

## Agent skills

- **Issue tracker**: see `docs/agents/issue-tracker.md`.
- **Triage labels**: see `docs/agents/triage-labels.md`.
- **Domain docs**: see `docs/agents/domain.md`.
