# software-factory

## Agent skills

### Issue tracker

Issues and specs live as local markdown under `.scratch/<feature>/`. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default roles, as a `Status:` line in each issue file. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` and `docs/adr/` at the root. See `docs/agents/domain.md`.

## Working here

`factory.yaml` is this project's manifest: the factory release it pins, its pack, the run contract (the commands that check, serve and seed it) and the agents it supports. Read it rather than guessing a command.

Build a spec's next batch with the `build` skill. Finish with `open-pr`: it opens the PR from the before-PR checkpoint's results.
