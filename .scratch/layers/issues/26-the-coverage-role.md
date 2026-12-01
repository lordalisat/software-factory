# 26: The `coverage` role

**What to build:** A project can name an optional `coverage` role in its run contract: the command that runs the tests with coverage, and the path of the lcov or Cobertura report it writes. The doctor's run contract rule checks it like the other commands. `example/` gets a coverage command. See spec decision 5.

**Blocked by:** None (can start immediately).

**Status:** resolved

- [x] A manifest with a `coverage` role passes the schema; one without it still passes
- [x] A `coverage` command that doesn't exist or isn't executable fails the run contract rule, naming the role
- [x] `example/`'s coverage command writes its report to the path its manifest names
- [x] The README's manifest example and run contract list show the role

## Comments

- 2026-12-01: Built. `run.coverage` is an optional mapping `{ command, report }` in the manifest schema; the run contract rule checks `run.coverage.command` like the other commands (problems keyed `run.coverage.command`). `example/coverage` runs the tests with node's coverage and writes `reports/lcov.info` (gitignored), as `example/factory.yaml` names; a test runs it and reads the report. README manifest example and `example/` run contract list show the role. Nothing left for a human.
