# 35: `factory retro <run>`

**What to build:** `factory retro <run>` gives the `retro` override what the run produced: the digest with excerpts, the before-PR findings per cycle, the commits, the PRs' review comments (people, review agents, external tools), the blocked questions with their answers, and the impact labels. It looks for findings that recur across batches, findings people or external tools raised that the reviews missed, review findings the person dismissed, and questions the spec should have answered, and routes each to its part. See spec decision 31.

**Blocked by:** 23 (The `retro` override), 28 (The impact label), 31 (Blocked batches and `factory answer`), 34 (The run digest).

**Status:** resolved

- [x] A finding a person or external tool raised that the reviews missed becomes a finding for the backbone (A25)
- [x] A finding that recurs across two batches is proposed as a lint rule or standard for the project
- [x] A question the person answered during the run becomes a finding for the pack
- [x] Each finding is routed as `retro` routes it (A9)

## Comments

- 2026-12-01: Built `src/retro.js` (`factory retro [<run>] [--agent <agent>]`, the latest run by default). It writes `<run>/retro.md`: mechanical leads first, each with its part (a before-PR finding in two or more batches, matched without its location, case or code marks → project lint rule or standard; a command not found in two batches → project; a person's or external tool's PR comment → backbone, when no before-PR finding had it; an answered question → the pack), then the digest (written if missing) with excerpts of the failed commands' output (`readRun` now exported from `src/digest.js`), and per batch its commits (the PR's, else those with before-PR results), its before-PR results per cycle, its impact label, its questions with their answers, and its PR's comments read with `gh api` (issue comments, reviews, inline comments), each marked a person's, a review agent's (`## <axis> review (advisory)`), an external tool's (another bot) or babysit's (its handled mark). It then runs the `retro` override on that file in a headless session of the person's agent (chosen as for `factory review`, allowed to write and run commands so it can file with `finding.js`), told to look for the four kinds of decision 31 and to file pack, factory and backbone findings without asking. The `retro` skill names the four kinds too (its lock hash is refreshed). README and the CLI usage describe it.
- 2026-12-01: Left for a human: a real run's retro (needs a run with PRs on GitHub and an agent). Dismissed review findings get no mechanical lead, since nothing in the run marks a dismissal reliably; the agent looks for them in the PR comments. The person's own comments and babysit's replies come from the same token's login, so they're told apart only by babysit's handled mark.
- 2026-12-01 (review fixes, branch `review-fixes`): `factory retro` now takes `(args, io)` with `git`, `gh`, `headless` and `release` in io; it shares the latest-run lookup with `factory run`/`answer` (`src/run-state.js`), the pack roles lookup (`packRoles`, `src/roles.js`) and `gh` (`src/gh.js`) with readiness and the run.
