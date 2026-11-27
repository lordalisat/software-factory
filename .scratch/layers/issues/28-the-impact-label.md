# 28: The impact label

**What to build:** The before-PR checkpoint labels each PR's impact as low, medium or high, with its reason, and `open-pr` puts it in the PR's evidence. It weighs the diff's size and the paths it touches (auth, migrations, CI, the manifest), the coverage of the changed lines where the run contract has `coverage`, and an agent's judgement. Nothing merges on it. See spec decision 28.

**Blocked by:** 18 (`open-pr`), 26 (The `coverage` role).

**Status:** ready-for-agent

- [ ] Every PR from `build` carries an impact label with its reason (A22)
- [ ] A change to CI or a migration is never labelled low
- [ ] Without a `coverage` role, the reason says coverage wasn't known
- [ ] The label is recorded with the before-PR results for the commit it ran on
