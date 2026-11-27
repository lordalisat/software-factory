# 26: The `coverage` role

**What to build:** A project can name an optional `coverage` role in its run contract: the command that runs the tests with coverage, and the path of the lcov or Cobertura report it writes. The doctor's run contract rule checks it like the other commands. `example/` gets a coverage command. See spec decision 5.

**Blocked by:** None (can start immediately).

**Status:** ready-for-agent

- [ ] A manifest with a `coverage` role passes the schema; one without it still passes
- [ ] A `coverage` command that doesn't exist or isn't executable fails the run contract rule, naming the role
- [ ] `example/`'s coverage command writes its report to the path its manifest names
- [ ] The README's manifest example and run contract list show the role
