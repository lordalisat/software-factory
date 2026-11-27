# 27: `factory readiness`

**What to build:** `factory readiness` reports what a project lacks for agents to build good code: ranked findings, one line each with a fix, and it always exits zero. It reports what files and commands show (spec decision 29): a devcontainer (its files; building it is `factory run`'s precondition), a check that runs lint, format, typecheck and tests, tests by kind with their count, how long check and test one take, coverage from the `coverage` role or that there's none, CI running the check, a ruleset on the default branch, `CODING_STANDARDS.md` and `GLOSSARY.md`, and which external quality tools are configured (listed, not a finding). It runs check and test one once to time them; `--quick` skips everything that runs a command.

**Blocked by:** 26 (The `coverage` role).

**Status:** ready-for-agent

- [ ] On a project without a devcontainer, lint, tests or coverage, it names each with a fix, and exits zero (A23)
- [ ] On `example/`, every finding it prints is one the example really lacks
- [ ] Findings are ranked, most limiting first
- [ ] `--quick` runs no project command, and says which findings it skipped
- [ ] Configured external tools (such as SonarQube, Codecov, CodeRabbit) are listed, not reported as findings
