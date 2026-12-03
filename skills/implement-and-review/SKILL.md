---
name: implement-and-review
description: "Have the pack's implement role build a batch or make a list of fixes, then run the before-PR checkpoint, sending its findings back through the implement role until it's clean. Use when build has an agreed batch, when babysit has fixes to make, or when the before-PR checkpoint needs to run again."
---

# Implement and review

You get what to build and the spec's path (none when there is none). What to build is one of:

- **a batch's tickets**, issues or change, from `build`;
- **a list of fixes**, from `babysit`: checkpoint findings, failing checks with their cause, and the changes review comments ask for, each with what it came from;
- **nothing**, when the branch changed without new work, such as a merge of the default branch: go straight to the checkpoint.

The pack's implement role makes every code change, and the before-PR checkpoint judges it. You run them in a loop until the checkpoint is clean.

`factory` below is the CLI as the `build` skill describes it, run from the project's root.

## 1. Read the roles, and refuse while a skill is shadowed

Run `factory roles` and take the skill on its `implement:` line: "the implement role" below means that skill. Then run `factory find-shadowed` with the implement role's skill, `implement-and-review`, `code-review`, `upstream-code-review`, `experience-review`, `security-review` and `clean-up`. When it exits 1, stop and show the person its output: it names each shadowed skill, the personal folder it's in, and the fix.

Done when you have the implement role and none of the skills is shadowed.

## 2. Implement

Run the implement role with what to build and the spec's path. When it asks a question, put it to the person as asked, and give it their answer. With no one at the keyboard, as in `factory run`, stop instead, leave the work as it is, and end with a last line `question: ` and the question: the run blocks the batch until `factory answer` resumes it.

Done when the implement role reports the work done and it's committed. With nothing to build, skip this step.

## 3. Run the before-PR checkpoint until it's clean

Each **cycle** runs on the committed branch, against the default branch (`origin/HEAD`):

1. **The check**: run `run.check` from the manifest. Exit 0 passes; otherwise its failures are findings. When the manifest has `run.coverage`, run its `command` too, so its `report` is for this commit.
2. **The environment run**: the reviews read the diff, so a broken build environment passes them. When the diff against the default branch touches the build environment, run what changed:
   - `.devcontainer/`: `npx @devcontainers/cli@0.72.0 build --workspace-folder .`, or `up` instead when the change is in how the container starts (its lifecycle commands, mounts or ports);
   - a Dockerfile or compose file: `docker build` of it, or `docker compose build` for a compose file;
   - a run contract command's script, a file a `run.` command in the manifest runs: that command, `run.serve` then `run.serve-stop`, `run.seed`, or `run.check`, whose run in the check you can reuse;
   - `.github/workflows/`: name the CI run of the changed workflow on this branch, with its result. When none has run yet because the branch isn't pushed, say so: the PR's own run is the evidence, and `babysit` watches it.

   A syntax check isn't a run. For each, record the command, its exit code and its output's tail, the last 20 lines. A command that fails is a finding, as the check's failures are. When the diff touches none of these, there's nothing to run: say so, and why.
3. **The reviews**, each in a fresh context and each given the spec's path:
   - `code-review`, reporting under `## Standards` and `## Spec`;
   - `experience-review` when the diff touches a UI (`run.ui` isn't empty, and the diff changes what a user sees); otherwise its section says "nothing to review" and why;
   - `security-review`, reporting under `## Security`.

   Start them as parallel sub-agents where the agent has them. Start each review's sub-agent as the `reviewer` agent where your agent supports agent types: it reads and runs, and can't edit. Without sub-agents, run each through `factory review`: `factory review code-review <spec-path>`, `factory review experience-review <spec-path>` and `factory review security`.
4. **The impact label**: judge the PR's **impact**, low, medium or high, from the diff against the default branch and the reviews: what could break, for whom, and how hard it would be to notice and undo. Write it as a first line `impact: <label>`, then your reason in a sentence or two. Nothing merges on it; it's evidence for the person.
5. **Record** the cycle, passed or failed. Write the results to a file outside the repository, each report unchanged under its heading:

   ```
   before-pr: pass | fail
   spec: <spec path>

   ## Check
   <pass, or the check's failures>

   ## Environment
   <each command run, its exit code and its output's tail; or "nothing to run:" and why>

   <code-review's ## Standards and ## Spec, experience-review's ## Experience, security-review's ## Security>

   ## Impact
   impact: low | medium | high
   <your reason>
   ```

   It's **pass** only when the check and the environment run passed and no review has a hard finding. Then run `factory before-pr record <results file>`. It records the results against HEAD, and refuses while changes are uncommitted or a section is missing. It adds to your reason the diff's size, the auth, migration, CI or manifest paths it touches, and the coverage of its changed lines from `run.coverage`'s report (or that coverage wasn't known), and raises a low label to medium when any of those says the change can't be low.
6. **On fail**: run the implement role with the spec's path and the findings to fix: every failure of the check and the environment run, every hard finding, and each judgement call you agree with. Note why for the rest. Its questions go to the person as in section 2. When it has committed the fixes, run the next cycle.

After five cycles without a clean one, stop: show the person the last results and ask how to go on. With no one at the keyboard, end with that as the `question: ` line.

Done when `factory before-pr show` exits 0: HEAD's results passed.

## 4. Clean up

When the environment run or a review served the app, run the `clean-up` skill, whether the checkpoint came clean or you stopped.

Done when the workspace is as the checkpoint found it. Report HEAD and its before-PR verdict to whoever called you.
