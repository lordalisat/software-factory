# 16: `batch`

**What to build:** An owned factory skill that reads a spec's ticket graph (`Blocked by:`, `Status:`), proposes the next batch (unblocked tickets that belong together and fit one PR), and hands it to `implement` once the person agrees.

**Blocked by:** 09 (The skill lint).

**Status:** ready-for-agent

- [ ] Given a ticket graph, it proposes only unblocked, unresolved tickets, and says why they belong in one PR
- [ ] It never starts work without the person agreeing to the batch
- [ ] It passes the skill lint
