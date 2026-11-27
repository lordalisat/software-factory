# 16: `batch`, the Pocock pack's next batch

**What to build:** A skill the Pocock pack owns, under `packs/pocock/skills/batch/`, that fills the next batch role: it reads a spec's ticket graph (`Blocked by:`, `Status:`) and proposes the next batch (unblocked tickets that belong together and fit one PR), returning the spec's path, the tickets and a one-line description to `build`.

**Blocked by:** 06 (The Pocock pack template), 09 (The skill lint).

**Status:** ready-for-agent

- [ ] Given a ticket graph, it proposes only unblocked, unresolved tickets, and says why they belong in one PR
- [ ] It returns the spec's path, the tickets and a description, and starts no work itself
- [ ] It passes the skill lint

## Comments

- 2026-11-26: Re-cut after ADR 0005. `batch` moved from the factory into the Pocock pack; `build` asks the person to agree.
