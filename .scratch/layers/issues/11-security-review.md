# 11: `security-review`

**What to build:** The before-PR checkpoint's security review: a review of the branch's diff for security issues, as a backbone skill. Decide here whether it's pinned from upstream or owned.

**Blocked by:** 09 (The skill lint).

**Status:** ready-for-agent

- [ ] A branch that adds an obvious injection or leaked secret gets a finding naming the file and line
- [ ] It runs in a fresh context, and through `factory review` in CI as an advisory comment
- [ ] The choice between upstream and owned is recorded in the ticket's comments
