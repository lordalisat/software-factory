# CI runs the factory from a copied workflow template, not a reusable workflow

The factory stays private under a personal account for now, and GitHub shares a private repo's reusable workflow only with private repos of the same owner. So `factory init` and `factory upgrade` copy a workflow template into each project instead. That workflow fetches the factory at the manifest's tag with a read-only token stored as a repo secret, then runs the `factory` CLI. The doctor checks that the copy matches the template of the pinned version. We chose one mechanism that works for a repo of any owner over a `uses:` line that would work only for repos the factory's owner owns.

## Considered Options

- **A reusable workflow called with one `uses:` line**: the least code in each project, but it can't be used from a colleague's repo or another org while the factory is private.
- **Make the factory public now**: removes the token and makes the reusable workflow usable everywhere. Deferred until the factory is more mature.

## Consequences

- Each project needs the token secret, and each collaborator needs read access to the factory repo.
- When the factory goes public, the token becomes unnecessary. The copied template can stay as it is or give way to a reusable workflow.
- An Azure Pipelines template for client repos (later) follows the same copy-and-check pattern.

## Update, 2026-12-02

The factory repo is now public. CI fetches the factory and its owned skills without a token, so projects no longer need the `FACTORY_TOKEN` secret or read access to the factory repo, and the template no longer mentions either. The copied template stays.
