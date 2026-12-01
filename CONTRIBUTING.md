# Contributing

## Feeding findings back

Projects use this repo's backbone, factory and pack. When working on one shows that something here should change, that finding comes back as a GitHub issue on this repo. Read access is enough to open one.

Usually `retro` opens it for you: it routes each finding to its part, and opens an issue for any that belong to the pack, the factory or the backbone. You can also open one by hand.

### A good finding

Label it `needs-triage`, and include:

- **Project**: where it happened, with a link to the PR, session or commit when there is one.
- **What happened**: what you saw, and what you expected instead.
- **Evidence**: output, a quote from a review, or the steps that show it.
- **Part**: the pack (how specs get written), the factory (the process from spec to merged PR) or the backbone (assurance and tools). See `GLOSSARY.md`.
- **Proposed change**: what you'd change here, if you know.

Something only your project needs belongs in that project's own standards, checks or scripts, not here.

### What happens next

Triage in this repo turns an accepted issue into a ticket in `.scratch/` and closes the issue with a link to it. It asks for more on the issue when needed, or closes it with a reason. The change then reaches your project as a release, through the upgrade PR.

## Working on this repo

Run `npm ci`, then `./check` (the lint and the tests). It's what CI runs on every PR. Tickets live in `.scratch/`; see `docs/agents/issue-tracker.md`. Releasing, with the agent trial, is in `RELEASING.md`.
