# 14: The `ship` skill

**What to build:** Finished work becomes a PR in one way, whatever the pack: the gate, then `code-review`, then `experience-review` when the diff touches a UI, then the PR body from the project's template with both reviews' findings as evidence. Ship refuses while the doctor or gate fails or a skill it uses is shadowed, and says why. It calls `acceptance-coverage` when coverage is missing, and uses `factory review` where the agent can't start sub-agents.

**Blocked by:** 07 (The shadowing rule), 09 (`factory gate` and coverage), 10 (The `acceptance-coverage` skill), 11 (The `code-review` override), 12 (`factory review`), 13 (`experience-review` and `clean-up` become owned skills).

**Status:** ready-for-agent

- [ ] A Chores change goes from `ship` to a PR with both reviews as evidence
- [ ] A failing doctor or gate stops `ship`, naming the rule
- [ ] A shadowed skill that `ship` uses stops it, naming the skill and folder (A4)
- [ ] `ship` doesn't rebase or check the branch against main
- [ ] Chores' agent instructions say "finish with the `ship` skill" instead of listing steps
