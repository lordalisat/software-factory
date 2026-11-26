# 25: How to adopt in Chores

**What to build:** A guide, `docs/adopting.md`, that the author follows from inside the Chores repo to adopt v1 the way any project would, with Chores as the worked example. The guide covers:
- the prerequisites: read access to this repo, the token secret, and the agents to list;
- running `setup-factory` (or `factory init`) from Chores, and what it writes;
- mapping Chores' existing `./check`, `./serve` and `./seed` onto the run contract;
- proposing the CI workflow and the ruleset, and applying them;
- checking the result: the doctor passes, a PR with a failing `check` can't merge, and a batch goes through `implement` and `open-pr`;
- removing the skills this repo now provides, and the personal `pr` skill, from the personal folders, and confirming the shadowing warning is gone.

The adoption itself is the author's, done from Chores. This ticket only writes the guide.

**Blocked by:** 20 (`factory init` and `setup-factory` with the Pocock pack), 22 (`factory upgrade` and the scheduled upgrade PR), 24 (The agent matrix).

**Status:** ready-for-agent

- [ ] `docs/adopting.md` takes a reader from a project without the factory to one where the doctor passes and CI is required, using only commands and skills this repo provides
- [ ] Every Chores-specific step is marked as an example, so the guide works for any project
- [ ] The README links it
