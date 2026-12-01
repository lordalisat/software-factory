# 28: The impact label

**What to build:** The before-PR checkpoint labels each PR's impact as low, medium or high, with its reason, and `open-pr` puts it in the PR's evidence. It weighs the diff's size and the paths it touches (auth, migrations, CI, the manifest), the coverage of the changed lines where the run contract has `coverage`, and an agent's judgement. Nothing merges on it. See spec decision 28.

**Blocked by:** 18 (`open-pr`), 26 (The `coverage` role).

**Status:** resolved

- [x] Every PR from `build` carries an impact label with its reason (A22)
- [x] A change to CI or a migration is never labelled low
- [x] Without a `coverage` role, the reason says coverage wasn't known
- [x] The label is recorded with the before-PR results for the commit it ran on

## Comments

- 2026-12-01: Built. The agent judges the label in a `## Impact` section of the before-PR results (`impact: low | medium | high`, then its reason; `build` step 5.3). `factory before-pr record` requires it and, in `src/impact.js`, weighs the branch's diff against `origin/HEAD` (lines changed, auth / migration / CI / manifest paths) and the share of changed lines covered in `run.coverage`'s lcov or Cobertura report, adds those to the reason, and raises a low label to medium when the diff touches those paths, changes more than 400 lines, or covers under half its changed lines. Without a `coverage` role (or with no report on disk) the reason says coverage wasn't known. The label is recorded in the commit's results file, `show --json` hands it on as `impact`, and `open.js` puts it in the PR's `## Evidence` with the rest. A22 against a real PR from `build` is left for a human (needs the sandbox repo); thresholds (400 lines, 50%) are first guesses to revisit with the ~30-PR comparison.
