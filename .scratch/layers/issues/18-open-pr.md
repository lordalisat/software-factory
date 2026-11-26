# 18: `open-pr`

**What to build:** The one way finished work becomes a PR, replacing the personal `pr` skill. It requires before-PR results for the head commit, running the checkpoint again if the branch changed. It writes the PR body from the PR template with the findings as evidence, a `Spec:` line and the closing lines the pack's close returned (copied, without knowing the tracker), opens the PR, and starts `babysit`.

**Blocked by:** 17 (`build`).

**Status:** ready-for-agent

- [ ] A sandbox batch goes from `open-pr` to a PR with the checkpoint's findings for its head commit, a `Spec:` line and close's lines (A15)
- [ ] A commit after the checkpoint makes it run again before opening
- [ ] A failing doctor or check stops it, naming the rule; a shadowed skill stops it (A4)
- [ ] It doesn't rebase or check the branch against main
- [ ] The example's agent instructions say "finish with `open-pr`" instead of listing steps

## Comments

- 2026-11-26: Re-cut after ADR 0005. `open-pr` copies close's lines instead of knowing the ticket format.
