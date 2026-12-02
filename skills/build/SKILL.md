---
name: build
description: "Take a batch from a ready spec to the point of opening its PR: agree the batch, check the spec is ready, have the pack build it, and run the before-PR checkpoint until it's clean. Use when the user wants to build a spec's next batch, or hands you a batch to build."
---

# Build a batch

`build` keeps the order of the checkpoints around one **batch**. The project's pack does the rest through its **roles**: next batch, implement, close and, optionally, spec check. You call the roles, the checkpoints judge, and the person decides.

`factory` below is the CLI at the release the project's manifest, `factory.yaml`, pins: `npx -y --allow-git=root 'github:lordalisat/software-factory#v<factory>'`, with `<factory>` from the manifest. Run it from the project's root.

## 1. Read the roles, and refuse while a skill is shadowed

Run `factory roles`. It prints a `<role>: <skill>` line for each role the pack fills, read from the pinned release's template of the manifest's pack. "Run the implement role" below means run the skill on its `implement:` line.

Then run `factory find-shadowed` with every skill this build uses: each role's skill, and `build`, `spec-review`, `code-review`, `upstream-code-review`, `experience-review`, `security-review`, `clean-up` and `open-pr`. When it exits 1, stop and show the person its output: it names each shadowed skill, the personal folder it's in, and the fix. A personal copy would run in place of the project's.

Done when you have the roles and none of the skills is shadowed.

## 2. Agree the batch

- **Handed a batch** (its spec's path and its tickets, issues or change): whoever handed it agreed to it. Go on.
- **Otherwise**: ask the person for the spec's path when you don't have it. Run the next-batch role with it and show the person its proposal: the batch, its description and what it left out. Ask whether to build that batch. Go on only on a yes. On a no, ask what to change, run the role again with that, and ask again. When it proposes no batch, report its reason and stop.

Done when the person has said yes to this batch. Keep the spec's path and the batch: every later step uses them.

## 3. Check the spec is ready

1. When the roles include `spec-check`, run it with the spec's path. When it fails, stop and show the person what it found.
2. Run the `spec-review` skill with the spec's path. On **fail**, stop before writing any code and show the person its verdict block: its findings are what the spec needs before building can start.

Done when `spec-review` passes.

## 4. Build

Start a branch for the batch from the default branch, unless you're on the batch's own branch already. Run the implement role with the batch and the spec's path. When it asks a question, put it to the person as asked, and give it their answer. With no one at the keyboard, as in `factory run`, stop instead, leave the work as it is, and end with a last line `question: ` and the question: the run blocks the batch until `factory answer` resumes it.

Done when the implement role reports the batch built and its work is committed.

## 5. Run the before-PR checkpoint until it's clean

Each **cycle** runs on the committed branch, against the default branch (`origin/HEAD`):

1. **The check**: run `run.check` from the manifest. Exit 0 passes; otherwise its failures are findings. When the manifest has `run.coverage`, run its `command` too, so its `report` is for this commit.
2. **The reviews**, each in a fresh context and each given the spec's path:
   - `code-review`, reporting under `## Standards` and `## Spec`;
   - `experience-review` when the diff touches a UI (`run.ui` isn't empty, and the diff changes what a user sees); otherwise its section says "nothing to review" and why;
   - `security-review`, reporting under `## Security`.

   Start them as parallel sub-agents where the agent has them. Without sub-agents, run each through `factory review`: `factory review code-review <spec-path>`, `factory review experience-review <spec-path>` and `factory review security`.
3. **The impact label**: judge the PR's **impact**, low, medium or high, from the diff against the default branch and the reviews: what could break, for whom, and how hard it would be to notice and undo. Write it as a first line `impact: <label>`, then your reason in a sentence or two. Nothing merges on it; it's evidence for the person.
4. **Record** the cycle, passed or failed. Write the results to a file outside the repository, each report unchanged under its heading:

   ```
   before-pr: pass | fail
   spec: <spec path>

   ## Check
   <pass, or the check's failures>

   <code-review's ## Standards and ## Spec, experience-review's ## Experience, security-review's ## Security>

   ## Impact
   impact: low | medium | high
   <your reason>
   ```

   It's **pass** only when the check passed and no review has a hard finding. Then run `factory before-pr record <results file>`. It records the results against HEAD, and refuses while changes are uncommitted or a section is missing. It adds to your reason the diff's size, the auth, migration, CI or manifest paths it touches, and the coverage of its changed lines from `run.coverage`'s report (or that coverage wasn't known), and raises a low label to medium when any of those says the change can't be low.
5. **On fail**: run the implement role with the spec's path and the findings to fix: every failure of the check, every hard finding, and each judgement call you agree with. Note why for the rest. Its questions go to the person as in step 4. When it has committed the fixes, run the next cycle.

After five cycles without a clean one, stop: show the person the last results and ask how to go on.

Done when `factory before-pr show` exits 0: HEAD's results passed.

## 6. Close

Run the close role with the batch. It returns the PR's closing lines: keep them unchanged for `open-pr`. When it committed changes, run `factory before-pr carry` with each file it changed. That carries the passing results to its commit. Only when it refuses, because the commit changes anything else, run step 5 again.

Done when `factory before-pr show` exits 0 on HEAD.

## 7. Clean up, and hand on

When a review served the app, run the `clean-up` skill.

Finish with the `open-pr` skill, giving it the spec's path and close's closing lines. It opens the PR from HEAD's before-PR results.
