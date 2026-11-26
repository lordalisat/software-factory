# 01: CLI skeleton and manifest validation

**What to build:** A project can run `factory doctor` straight from a tag of this repo with `npx`, with nothing installed. The doctor validates the manifest against its schema and prints one line per conformance rule, with a fix for each failure. The factory gets its own check, and the README describes the manifest, pack binding and run contract as the spec does.

**Blocked by:** None (can start immediately).

**Status:** resolved

- [x] `factory doctor` runs with `npx` from a git tag of the factory, with no install step
- [x] A manifest missing a required key, or with a wrong type, fails the doctor with a line naming the key and a fix
- [x] A valid manifest passes, one line per rule
- [x] The factory's own check runs its tests and lint, and is what its CI runs
- [x] The README no longer mentions the run contract and workflow adapter as markdown files, and links the spec, glossary and ADRs

## Comments

- 2026-11-26: Implemented in PR #4. Verified by hand outside the sandbox: `npx -y --allow-git=root 'github:lordalisat/software-factory#<ref>' doctor` passes on a valid `factory.yaml` (exit 0) and fails with a fix otherwise. npm 12 needs `--allow-git=root`, and zsh needs the package spec quoted. Tag `v0.1.0` after merge.
