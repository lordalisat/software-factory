---
name: batch
description: "The Pocock pack's next batch role: propose the next batch of tickets to build from a spec's ticket graph. Use when build asks what to build next."
---

# Propose the next batch

`build` calls this with a spec's path. You propose; `build` asks the person to agree. Your whole output is the proposal: leave the tickets, their statuses and the branch as they are.

## 1. Find the frontier

The **frontier** is the spec's open tickets with no open blocker: a ticket is open until its status is `resolved` (or `wontfix`), and unblocked when every ticket under its `Blocked by:` is resolved. `docs/agents/issue-tracker.md` says which tracker the project uses.

- **Markdown tracker**: from the project's root, run `frontier.js` from this skill's folder with the spec's path. It prints one frontier ticket per line (path, status and title, tab-separated) and warns about a `Blocked by:` number with no ticket (it counts that blocker as open).

  ```sh
  node <this skill's folder>/frontier.js <spec path>
  ```

- **GitHub**: list the spec's open child issues and keep those with no open blocker, as the tracker doc's **Frontier query** and **Count open blockers** describe.

## 2. Pick the batch

From the frontier, keep the tickets whose status is the AFK-ready triage role (`ready-for-agent`, or its label in `docs/agents/triage-labels.md`). Read each one. The batch is the tickets that **belong together**: they touch the same module or surface, or one sets up what another finishes, so a reviewer reads them as one change. It **fits one PR**: one reviewer, one sitting. A single ticket is a good batch; when tickets pull in different directions, take the most cohesive group and leave the rest for the next batch.

Done when every frontier ticket is either in the batch or left out with a reason (another area, too large together, needs triage, waiting on a person).

## 3. Return

```
spec: <spec path>
batch:
- <ticket path, or #N on GitHub>
description: <one line: what the batch delivers>
why one PR: <what ties the tickets together>
left out:
- <ticket>: <reason>
```

When nothing is ready, return `batch: none` with the reason: every ticket resolved (the spec is built), or what holds the open ones (their blockers, or triage states waiting on a person).
