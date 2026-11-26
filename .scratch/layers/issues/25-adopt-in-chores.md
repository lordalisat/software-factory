# 25: Adopt in Chores

**What to build:** Once v1 works on the example project and the sandbox, Chores adopts it: a manifest, the CI workflow and its ruleset, the pinned skills restored by its devcontainer, its agent instructions saying "finish with `open-pr`", and the session hooks. The skills this repo provides, and the personal `pr` skill, then leave the author's personal folders.

**Blocked by:** 20 (`factory init` and `setup-factory` with the Pocock pack), 22 (`factory upgrade` and the scheduled upgrade PR), 24 (The agent matrix).

**Status:** ready-for-agent

- [ ] `factory doctor` passes on Chores, and its CI runs the workflow, required by its ruleset
- [ ] A Chores PR with a failing `check` can't merge (A3)
- [ ] Opening Chores' devcontainer restores the pinned skills with no other install (A1)
- [ ] A Chores batch goes from `batch` through `implement` and `open-pr` to a PR
- [ ] The pinned skills and `pr` are gone from the author's personal skills folders
