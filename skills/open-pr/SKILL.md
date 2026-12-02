---
name: open-pr
description: "Open the PR for finished work: require passing before-PR results for the head commit, run the pack's close role for the batch, write the body from the repo's PR template with those results as evidence, a Spec: line and close's closing lines, open it, and start babysit. Use when a batch is built, when build hands on, or when the user wants a PR opened or a PR body written."
---

# Open the PR

`open-pr` is the one way finished work becomes a PR. It opens one only from passing **before-PR results** for the head commit, so the PR's evidence is what the checkpoint found on the code it shows.

You get the spec's path and the **batch**, usually from `build`. You run the pack's close role with the batch, and copy the **closing lines** it returns as they are: they say what the PR closes in the pack's own terms, and you don't need to know its tracker. Never write closing lines yourself.

`factory` below is the CLI as the `build` skill describes it, run from the project's root.

## 1. Refuse while a skill is shadowed, or the doctor fails

Run `factory roles` and take the skill on its `close:` line: "the close role" below means that skill. Then run `factory find-shadowed` with every skill this uses: the close role's skill, `open-pr`, `babysit`, and `implement-and-review` with the before-PR checkpoint's `code-review`, `upstream-code-review`, `experience-review`, `security-review` and `clean-up`. When it exits 1, stop and show the person its output: it names each shadowed skill, the personal folder it's in, and the fix.

Then run `factory doctor`. When it exits 1, stop and show the person each `✗` line: each names the rule that failed and its fix. CI runs the same doctor, so the PR couldn't merge.

Done when no skill is shadowed and the doctor passes.

## 2. Have passing results for HEAD

Commit any work left on the branch first. Then run `factory before-pr show`.

- **Exit 0**: HEAD's results passed. Go on.
- **No results for HEAD**: the branch changed since the checkpoint last ran. Run the `implement-and-review` skill with nothing to build and the spec's path (the latest results' `spec:` line has it when you weren't given it): it runs the checkpoint until it's clean. Then run `factory before-pr show` again.
- **The results failed**: stop, and show the person the failed sections: the check's failures, the environment run's, and each review's hard findings. A PR doesn't open on a failing check.

Done when `factory before-pr show` exits 0.

## 3. Close the batch

Run the close role with the batch. It makes the batch's closing changes on the branch and returns the PR's closing lines: keep them unchanged. Opened without a batch, ask the person which tickets the PR closes, and run the close role with those; when they say none, skip the close role and there are no closing lines.

When the close role committed changes, run `factory before-pr carry` with each file it changed. That carries the passing results to its commit. Only when it refuses, because the commit changes anything else, run the `implement-and-review` skill again with nothing to build and the spec's path.

Done when `factory before-pr show` exits 0 on HEAD. Then save what `factory before-pr show --json` prints to a file outside the repository: it's the PR's evidence, in the form `open.js` reads.

## 4. Write the body

Start from the repo's PR template, `.github/pull_request_template.md`, in a file outside the repository. Fill in its prose sections, such as the summary and the merge danger, from the batch and the spec, in the glossary's words. Leave `## Evidence` and `## Batch` as they are: the next step fills them. Without a template, write a `## Summary` section only.

Write the closing lines, unchanged, to another file.

## 5. Open it

Push the branch with `git push -u origin HEAD`. Never force-push, and never rebase or bring the branch up to date with the default branch: the project's ruleset does that check, and `babysit` merges the default branch in when it's behind.

Then, from the project's root, run `open.js` from this skill's folder:

```sh
node <this skill's folder>/open.js --title "<the PR's title>" --body <body file> --results <results file> --closing <closing lines file>
```

It refuses results that aren't for HEAD or didn't pass. It writes the results, with their impact label, under `## Evidence` (results recorded before the `## Environment` section existed say none was recorded), and under `## Batch` a `Spec:` line (CI's reviews read the spec from it; none when the results' spec is `none`) and the closing lines. Then it opens the PR with `gh` and prints its URL. When the branch already has an open PR, such as the one that set the factory up, it fills that PR's body instead of opening another, and replaces its title only when you pass `--title`. When it can't, it says why and leaves the filled body in the body file: fix what it named and run it again.

Done when it prints the PR's URL.

## 6. Hand on to babysit

Give the person the PR's URL. Then start the `babysit` skill with it: it watches the PR until it's merged, closed or idle.
