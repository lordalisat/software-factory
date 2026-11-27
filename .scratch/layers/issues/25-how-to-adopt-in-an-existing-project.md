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

**Status:** ready-for-agent

- [ ] `docs/adopting.md` takes a reader from a project without the factory to one where the doctor passes and CI is required, using only commands and skills this repo provides
- [ ] Every Chores-specific step is marked as an example, so the guide works for any project
- [ ] Following it from inside Chores is the guide's first real test
- [ ] The README links it

## Comments

- 2026-11-27: The guide includes `factory readiness` (spec decision 29).
