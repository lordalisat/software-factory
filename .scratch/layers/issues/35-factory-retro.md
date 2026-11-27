# 35: `factory retro <run>`

**What to build:** `factory retro <run>` gives the `retro` override what the run produced: the digest with excerpts, the before-PR findings per cycle, the commits, the PRs' review comments (people, review agents, external tools), the blocked questions with their answers, and the impact labels. It looks for findings that recur across batches, findings people or external tools raised that the reviews missed, review findings the person dismissed, and questions the spec should have answered, and routes each to its part. See spec decision 31.

**Blocked by:** 23 (The `retro` override), 28 (The impact label), 31 (Blocked batches and `factory answer`), 34 (The run digest).

**Status:** ready-for-agent

- [ ] A finding a person or external tool raised that the reviews missed becomes a finding for the backbone (A25)
- [ ] A finding that recurs across two batches is proposed as a lint rule or standard for the project
- [ ] A question the person answered during the run becomes a finding for the pack
- [ ] Each finding is routed as `retro` routes it (A9)
