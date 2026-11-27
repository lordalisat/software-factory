# 11: `security-review`

**What to build:** The before-PR checkpoint's security review: a review of the branch's diff for security issues, as a backbone skill. Decide here whether it's pinned from upstream or owned.

**Blocked by:** 09 (The skill lint).

**Status:** ready-for-agent

- [ ] A branch that adds an obvious injection or leaked secret gets a finding naming the file and line
- [ ] It runs in a fresh context, and through `factory review` in CI as an advisory comment
- [ ] The choice between upstream and owned is recorded in the ticket's comments

## Comments

- 2026-11-27: **Owned, not pinned from upstream.** No upstream source fits the pins: `mattpocock/skills` has no security review at the pinned commit, Claude Code's built-in `/security-review` is a bundled command of one agent (not an Agent Skills skill a lock can pin), and `anthropics/claude-code-security-review` is a GitHub Action bound to Claude. An owned skill can follow the factory's shape: a fresh context, a `factory review security` fallback, `path:line` findings, pass or fail. It lives in `skills/security-review/SKILL.md`.
- 2026-11-27: Built on branch `ticket-11-security-review`. Trial: a throwaway commit adding `example/export.js` with a query parameter in `execSync` and a hard-coded `sk_live_` key, reviewed by a fresh agent following the skill against `HEAD~1`. It failed the branch with two hard findings, `example/export.js:9` (command injection) and `example/export.js:5` (leaked secret, shown as `sk_l…` and with "rotate" in the fix), plus one judgement call. The skill names `factory review security` as its fallback where the agent has no sub-agents and as the CI path, posting an advisory comment. Running it in CI waits on ticket 14 (`factory review`), which doesn't exist yet. Left for the agent matrix (ticket 24): Claude Code ships a built-in `/security-review` command with the same name. Check that the project skill wins there, or rename the skill.
