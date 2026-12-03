---
name: babysit
description: "Watch one open PR until it's merged, closed or idle: fix failing checks and make the changes review comments ask for through implement-and-review, merge the default branch in when the branch is behind, push and update the PR's evidence, and reply to each comment handled. Asks before acting on design, spec or scope questions. Use when open-pr hands on a PR, when the user wants a PR watched, or for one pass over a PR."
---

# Babysit a PR

You get one PR: its number or URL. Babysitting it means handling what happens on it until it's **merged**, **closed** or **idle**: failing checks, a branch behind its base, and review comments. A failing check from an external tool, such as SonarQube or Codecov, is a failing check like CI's. A comment from a review tool, such as CodeRabbit, is a comment like a person's. You call no tool's API: what they say reaches the PR as checks and comments.

**You never** merge, force-push, rebase, resolve someone else's review thread, or dismiss a review. Those are the person's.

`factory` below is the CLI as the `build` skill describes it. `pr.js` is in this skill's folder, and `open.js` in the `open-pr` skill's. Run them from the project's root.

## How long you watch

- **One pass**: when you're told to make one pass, when you run headless with no one to answer (such as in a `factory run`), or when the agent can't wait and come back. Make one pass, report, and exit. `factory run` starts a pass for each new event on its PRs.
- **A loop**: otherwise. Make a pass, then wait a few minutes and make the next, until a pass says stop. The PR is **idle** when nothing has happened on it for an hour, or for the time the person set; pass it to `pr.js status` with `--idle <minutes>`.

## A pass

### 1. See what there is to handle

Run `factory find-shadowed babysit implement-and-review open-pr`. When it exits 1, stop and show its output: it names each shadowed skill and the fix. `implement-and-review` makes every code change a pass needs, through the pack's implement role, as it does for `build`, and checks the skills it uses itself.

Then run `node <this skill's folder>/pr.js status <PR>`. It prints the PR's state, how many commits it's behind its base branch, its failing and running checks, and every comment and review nobody has handled yet, each with a ref such as `review-comment/123`. Its `next:` line says what to do:

- **stop**: the PR is merged, closed or idle. When it's merged, run `factory clean-up` first: it removes the merged worktrees and branches, stopping what each served, and fast-forwards the default branch; put what it kept, and why, under `did:`. Then report (step 7) and end the watch.
- **wait**: checks are still running, or nothing needs handling. In a loop, wait and run it again. In one pass, report and exit.
- **act**: go on with the steps below, for each thing it lists.

Get onto the PR's head branch, at the head commit `pr.js` printed: `git switch <head branch>`, then `git pull --ff-only`.

### 2. Sort the comments

For each comment, decide which it is:

- **A concrete change**: it asks for a specific change, and you agree it's right. Make it in step 4.
- **A question for the person**: it questions the design or the spec, you disagree with it, or doing it would widen the PR's scope beyond its batch. Don't act on it. In a loop, ask the person, quoting the comment, and do what they decide. In one pass, put it under `asks:` in the report and leave it unhandled.
- **Nothing to change**: a question you can answer from the code, a review tool's passing report, or a change already made. Its reply in step 6 says so, and why.

### 3. Bring the branch up to date

When the branch is behind its base, run `git fetch origin <base branch>` and `git merge origin/<base branch>`. Resolve each conflict keeping both sides' intent; ask the person when you can't tell what one side meant. Commit the merge. Never rebase.

### 4. Fix and review, through implement-and-review

List what to change:

- **Failing checks**: read why each failed. For a GitHub Actions run, `gh run view <run id> --log-failed`; for an external tool, its check's details page. Reproduce it locally where you can, with `run.check` from the manifest. List the failure and its cause. Fix the cause, not the check.
- **Concrete changes**: list each one, quoting the comment it came from.

Run the `implement-and-review` skill with the spec's path and the list of fixes: the spec's path from the PR body's `Spec:` line (none when it has none). After a merge with nothing else to change, run it with nothing to build: the checkpoint still runs on the merge. It runs the pack's implement role, then the before-PR checkpoint until it's clean. When it asks a question, in a loop put it to the person and give it their answer; in one pass, put it under `asks:` and exit without pushing. When it stops at its cycle limit without a clean cycle, in a loop ask the person how to go on; in one pass, put it under `asks:` and exit without pushing.

When the pass merged nothing and has nothing to change, skip this step and the next.

Done when it reports the checkpoint clean.

### 5. Push, and update the evidence

When `factory before-pr show` exits 0, push with `git push origin HEAD`. When the push is rejected because the PR moved, pull and go back to step 4, with nothing to build when the pull brought nothing to fix; never force-push.

Then save what `factory before-pr show --json` prints to a file outside the repository, and update the PR's evidence:

```sh
node <the open-pr skill's folder>/open.js --edit <PR> --results <results file>
```

It replaces the body's `## Evidence` with the results for the PR's head commit, and refuses results for another commit or failed ones.

Done when the PR's head is HEAD and its evidence is HEAD's passing results.

### 6. Reply to each comment you handled

Write the reply to a file, then run `node <this skill's folder>/pr.js reply <PR> --body <reply file> <ref>`. Say what changed and in which commit, or why nothing did. A reply to one review comment goes into its thread; give several refs to answer them in one comment on the PR. The reply marks them handled, so no later pass handles them again. Reply only after the push, so the commits you name are on the PR.

Leave threads open: the person who started a thread resolves it.

### 7. Report

End each pass with:

```
babysit: #<PR> <open | merged | closed | idle>
did: <each fix, merge and reply, with its commit; or nothing>
asks: <each question for the person, with the comment's ref; or none>
next: <act | wait | stop>
```

In a loop, give the person this report when the watch ends, and each time you ask them something.
