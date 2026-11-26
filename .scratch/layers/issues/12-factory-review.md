# 12: `factory review`

**What to build:** `factory review <axis>` runs one review in a fresh headless session: the person's own agent locally, and the agent the manifest names in CI, where it posts its findings as an advisory PR comment when the project provides an API key.

**Blocked by:** 01 (CLI skeleton and manifest validation), 05 (The CI gate).

**Status:** ready-for-agent

- [ ] Locally, a review runs headless in the agent from the command line or the person's config, for each of the four supported agents
- [ ] Each review starts from only the diff and its brief (A12)
- [ ] In CI, the review uses the manifest's agent and posts a comment; it never blocks a merge
- [ ] Without an API key, CI skips the review
