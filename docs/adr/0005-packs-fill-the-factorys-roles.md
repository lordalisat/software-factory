# Packs fill the factory's roles

ADR 0003 drew the factory as the shared process from a ready spec to a merged PR, with tickets and batches in it. But cutting work up, building it and closing it are how a method organises work: Pocock cuts tickets with a `Blocked by:` graph and builds them with `implement`; OpenSpec plans a change with a flat `tasks.md`, builds it with `/opsx:apply` and archives it (see `.scratch/layers/research/openspec.md`). So the factory keeps only what's the same for every method, the order of the checkpoints, and calls the pack for the rest through **roles** the pack template names:

- **next batch**: the spec's path, the batch (ticket paths, issue numbers or an OpenSpec change) and a one-line description;
- **implement**: build that batch;
- **close**: make the batch's closing changes on the branch (mark tickets resolved, archive a change) and return the PR's closing lines (`Closes #N`, ticket paths);
- **spec check** (optional): a mechanical check of a spec, such as `openspec validate --strict`.

The factory's `build` skill runs them in order: next batch (confirmed by the person, or a batch it's handed), spec check, spec ready, implement, the before-PR checkpoint until clean, close, then `open-pr` and `babysit`. The project's manifest still names only its pack; the roles come from the pinned release's pack template.

## Considered Options

- **Override `implement` in the factory**: keeps one familiar name, but in an OpenSpec project `implement` would wrap `apply`, and the factory would still read Pocock's tickets.
- **Tickets as the factory's format, cut from any pack's spec**: one batching skill for everyone, but OpenSpec already has its own unit of work (a change) and would be forced through a second, redundant one.
- **An after-merge role**: closing after the merge matches OpenSpec's recommended archive timing, but needs something running after the merge, and `babysit` may have gone idle. Closing in the PR is atomic: the tickets close, and the change archives, when the PR merges.

## Consequences

- The factory pins nothing upstream; it owns `build`, `open-pr` and `babysit`. Pocock's `to-tickets`, `triage` and `implement` are the Pocock pack's, and `batch` is a skill the pack owns. `implement-spec` isn't pinned.
- Packs may own skills. The skill lint and the lock rule treat them like the backbone's.
- `open-pr` copies close's lines into the PR and never knows the tracker. With GitHub issues, GitHub closes them when the PR merges into the default branch.
- `build` is interactive: when a pack's implement stops to ask, `build` asks the person. Unattended building is later. (Amended by [ADR 0006](0006-unattended-runs-in-containers.md): v1 ends with unattended runs, where a question blocks the batch.)
- The doctor checks that each role names a skill the release pins or the pack owns, for that pack.
