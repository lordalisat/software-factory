# v1 judges specs and builds with agents, not with acceptance-criterion IDs

The first design tied tests to specs mechanically: a pack command printed each spec's criterion IDs, a stack command printed the IDs that tests named, and the gate failed on the difference. For v1 we rely on agent judgement instead. `spec-review` judges whether a spec is ready to build from, and `code-review`'s Spec axis judges whether the build matches it. We chose this because the hard question is whether the spec has everything needed, which an ID count can't answer. The mechanical path also needed a per-pack `criteria` command, a per-stack `covered` command and a naming convention in every test framework before giving any value.

## Consequences

- The manifest loses the `criteria` and `covered` commands. No checkpoint fails on criteria alone.
- Mechanical coverage is recorded under the spec's Later section. It comes back if agent reviews turn out to miss untested criteria.
