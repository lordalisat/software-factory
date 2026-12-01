# 27: `factory readiness`

**What to build:** `factory readiness` reports what a project lacks for agents to build good code: ranked findings, one line each with a fix, and it always exits zero. It reports what files and commands show (spec decision 29): a devcontainer (its files; building it is `factory run`'s precondition), a check that runs lint, format, typecheck and tests, tests by kind with their count, how long check and test one take, coverage from the `coverage` role or that there's none, CI running the check, a ruleset on the default branch, `CODING_STANDARDS.md` and `GLOSSARY.md`, and which external quality tools are configured (listed, not a finding). It runs check and test one once to time them; `--quick` skips everything that runs a command.

**Blocked by:** 26 (The `coverage` role).

**Status:** resolved

- [x] On a project without a devcontainer, lint, tests or coverage, it names each with a fix, and exits zero (A23)
- [x] On `example/`, every finding it prints is one the example really lacks
- [x] Findings are ranked, most limiting first
- [x] `--quick` runs no project command, and says which findings it skipped
- [x] Configured external tools (such as SonarQube, Codecov, CodeRabbit) are listed, not reported as findings

## Comments

- 2026-12-01: Built `factory readiness [--quick]` (`src/readiness.js`). Findings, ranked by a fixed order (no tests, check fails, check doesn't run the tests, no CI running check, no devcontainer, no ruleset, no linter, no typecheck, coverage, slow test one, no end-to-end tests with a UI, no format check, slow check, CODING_STANDARDS.md, GLOSSARY.md), print one line each as `N. <finding>; fix: <fix>`; then facts (tests by kind and count, check and test-one times, line coverage from the lcov or Cobertura report), configured external tools (listed, never findings), and what `--quick` skipped. It always exits 0. Lint/format/typecheck/tests are read from the check command, its script and the package.json scripts it calls; test kinds from test file paths. It runs check, test one (on the first test file) and coverage once each, and asks `gh` for the default branch's rules; when gh can't tell (no auth, private repo on a free plan) it prints `not checked:` instead of a finding. Tests use an injected runner and gh. Left for a human: the ruleset query against a real GitHub repo was only exercised here as a 403 from this repo's plan; on example/ it asks about the containing repo's default branch.
- 2026-12-01 (review fixes, branch `review-fixes`): The code review found `factory readiness` missing from the README (decision 15) and readiness not wired into `factory run`: the README now has it, and `factory run` prints its `--quick` findings as warnings once the preconditions pass, before any container starts, never stopping the run. `readiness()` is exported for that; `gh` comes from the shared `src/gh.js`.
