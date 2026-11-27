# 19: `babysit`

**What to build:** An owned factory skill that watches one PR until it's merged, closed, or idle for a set time. It fixes CI failures and review comments asking for a concrete change, reruns the before-PR checkpoint and updates the evidence after each fix, and replies to each comment it handles. It asks before acting on comments about the design or spec, ones it disagrees with, or scope. It loops where the agent can, and otherwise makes one pass per run.

**Blocked by:** 18 (`open-pr`).

**Status:** ready-for-agent

- [ ] A failing CI run on its PR gets fixed and pushed, with the evidence updated (A16)
- [ ] A comment asking for a concrete change gets the change and a reply saying what changed
- [ ] A comment questioning the design makes it ask the person instead of acting
- [ ] It never merges, force-pushes, resolves someone else's thread or dismisses a review
- [ ] It stops and reports on merge, close or idle
- [ ] A branch behind the default branch gets the default branch merged in, with conflicts resolved, never rebased
- [ ] A failing external check (such as SonarQube) or an external reviewer's comment (such as CodeRabbit) is handled like CI and a person's comment
- [ ] Given one PR and no loop, it makes one pass and exits, so `factory run` can start it per event

## Comments

- 2026-11-27: Amended after ADR 0006: `babysit` brings its branch up to date, handles external tools' checks and comments, and runs as short passes in a run.
- 2026-11-27: Built `skills/babysit/` (owned, factory): `SKILL.md` (one pass or a loop; a pass = `factory shadowed` -> `pr.js status` -> sort comments into concrete change / question for the person / nothing to change -> merge the base branch in when behind, never rebasing -> fix failing checks and concrete changes -> rerun the before-PR checkpoint as `build` step 5 -> `git push origin HEAD` -> `open.js --edit` -> `pr.js reply` -> a `babysit:`/`did:`/`asks:`/`next:` report) and `pr.js`. `pr.js status <PR> [--idle <minutes>]` lists failing and running checks (check runs and statuses, so CI and external tools such as SonarQube alike), commits behind the base, and unhandled comments, inline review comments and reviews (people and tools such as CodeRabbit alike), then `next: act | wait | stop` (merged, closed, or idle: no PR activity for 60 minutes by default). `pr.js reply <PR> --body <file> <ref>...` replies in the review thread or on the PR with a `<!-- babysit handled: ... -->` mark, which later passes read to skip handled comments; it never resolves threads. `open-pr`'s `open.js` gained `--edit <PR> --results <file>`: replaces only `## Evidence` with passing results for the PR's head commit, via `gh pr edit`. One-pass mode (told to, headless, or no way to wait) makes one pass, reports and exits, for `factory run` (33); in one pass, design/spec/scope/disagreement comments go under `asks:` unhandled. Tested with `gh` and `git` stubbed on PATH; no real PR was touched. Left for the user: the A16 sandbox criterion, a real PR on the sandbox repo with a failing CI run, a review comment asking for a concrete change and one questioning the design, babysat to a fix, an updated evidence section and replies, with no merge; and that the sandbox's `gh api` allows the review-comment reply POST (`repos/{owner}/{repo}/pulls/<N>/comments/<id>/replies`).
