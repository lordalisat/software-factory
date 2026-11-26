# 01: CLI skeleton and manifest validation

**What to build:** A project can run `factory doctor` straight from a tag of this repo with `npx`, with nothing installed. The doctor validates the manifest against its schema and prints one line per conformance rule, with a fix for each failure. The factory gets its own check, and the README describes the manifest, pack binding and run contract as the spec does.

**Blocked by:** None (can start immediately).

**Status:** ready-for-agent

- [ ] `factory doctor` runs with `npx` from a git tag of the factory, with no install step
- [ ] A manifest missing a required key, or with a wrong type, fails the doctor with a line naming the key and a fix
- [ ] A valid manifest passes, one line per rule
- [ ] The factory's own check runs its tests and lint, and is what its CI runs
- [ ] The factory's own check validates its docs: relative links resolve, every ticket has a `Status:` from the triage labels, and every `Blocked by:` names an existing ticket with no cycles
- [ ] The README no longer mentions the run contract and workflow adapter as markdown files, and links the spec, glossary and ADRs
