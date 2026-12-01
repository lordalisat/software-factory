# 25: How to adopt in an existing project

**What to build:** A guide, `docs/adopting.md`, that a project's owner follows from inside an existing project to adopt v1. Chores is the worked example. The guide covers:
- the prerequisites: read access to this repo, the token secret, and the agents to list;
- running `setup-factory` (or `factory init`) from the project, and what it writes;
- mapping the project's existing commands onto the run contract (for Chores: `./check`, `./serve` and `./seed`);
- running `factory readiness` and acting on its findings, such as a missing devcontainer or coverage;
- proposing the CI workflow and the ruleset, and applying them;
- checking the result: the doctor passes, a PR with a failing `check` can't merge, and a batch goes through `build` and `open-pr`;
- removing the skills this repo now provides, and the personal `pr` skill, from the personal folders, and confirming the shadowing warning is gone.

The adoption itself is the project owner's, done from the project. This ticket only writes the guide.

**Blocked by:** 20 (`factory init` and `setup-factory` with the Pocock pack), 22 (`factory upgrade` and the scheduled upgrade PR), 24 (The agent matrix), 27 (`factory readiness`).

**Status:** resolved

- [x] `docs/adopting.md` takes a reader from a project without the factory to one where the doctor passes and CI is required, using only commands and skills this repo provides
- [x] Every Chores-specific step is marked as an example, so the guide works for any project
- [ ] Following it from inside Chores is the guide's first real test — left for a human, see below
- [x] The README links it

## Comments

- 2026-11-27: The guide includes `factory readiness` (spec decision 29).
- 2026-12-01: Built on branch `t25`. `docs/adopting.md`, in seven steps: prerequisites (read access, Node and `gh`, the `FACTORY_TOKEN` token, and choosing agents from the release's trial results in `RELEASE-NOTES.md`); `factory init` (or the `setup-factory` skill, which init installs) and each file it writes; mapping commands onto the run contract; `factory readiness` and its common findings; the secrets, the setup PR, then the ruleset once the `factory` job has passed once; checking the result (doctor, a throwaway PR with a failing `check` shown `BLOCKED`, a batch through `build` and `open-pr`); and moving the shadowing personal skills and `pr` out, until the doctor's `shadowing` line is `✓`. Every Chores paragraph says it's an example. The README links it from its intro. `test/adopting.test.js` holds the guide to the repo: every `factory <command>` it names is in the CLI's usage, every skill it tells the reader to run is owned here or by a pack, each Chores paragraph is marked as an example, and the README links it.
- Left for a human: following the guide from inside Chores, its first real test; this sandbox can't reach that repo. The Chores run contract in step 3 is written from the spec's `./check`, `./serve`, `./seed`; its `serve-stop` and `test-one` lines are placeholders to confirm there. `gh pr view --json mergeStateStatus` showing `BLOCKED` for a failing required check is unverified against a live repo.
