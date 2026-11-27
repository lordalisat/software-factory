---
name: batch
description: "The Pocock pack's next batch role: propose the next batch of tickets to build from a spec's ticket graph. Use when build asks what to build next."
---

# Propose the next batch

Read the spec's tickets in the issue tracker (see `docs/agents/issue-tracker.md`): each ticket's `Status:` and its `Blocked by:` list, as `to-tickets` cut them.

Propose unblocked tickets that aren't resolved, belong together, and fit one PR. A ticket is unblocked when every ticket it lists under `Blocked by:` is resolved.

Return, and start no work yourself:

- the spec's path;
- the batch: the tickets' paths, or their issue numbers on GitHub;
- a one-line description of the batch, and why its tickets belong in one PR.
