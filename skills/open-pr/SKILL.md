---
name: open-pr
description: "Open the PR for finished work: require passing before-PR results for the head commit, write the body from the repo's PR template with those results as evidence, a Spec: line and close's closing lines, open it, and start babysit. Use when a batch is built and closed, when build hands on, or when the user wants a PR opened or a PR body written."
---

# Open the PR

`open-pr` is the one way finished work becomes a PR. It opens one only from passing **before-PR results** for the head commit, so the PR's evidence is what the checkpoint found on the code it shows.

You get the spec's path and the **closing lines** the pack's close role returned, usually from `build`. Copy the closing lines as they are: they say what the PR closes in the pack's own terms, and you don't need to know its tracker. When you weren't given closing lines, ask the person for them; "none" is an answer. Never write closing lines yourself.

`factory` below is the CLI at the release the project's manifest, `factory.yaml`, pins: `npx -y --allow-git=root 'github:lordalisat/software-factory#v<factory>'`, with `<factory>` from the manifest. Run it from the project's root.

## 1. Refuse while a skill is shadowed, or the doctor fails

Run `factory shadowed` with every skill this uses: `open-pr`, `babysit`, and the before-PR checkpoint's `code-review`, `upstream-code-review`, `experience-review`, `security-review` and `clean-up`. When it exits 1, stop and show the person its output: it names each shadowed skill, the personal folder it's in, and the fix.

Then run `factory doctor`. When it exits 1, stop and show the person each `✗` line: each names the rule that failed and its fix. CI runs the same doctor, so the PR couldn't merge.

Done when no skill is shadowed and the doctor passes.

## 2. Have passing results for HEAD

Commit any work left on the branch first. Then run `factory before-pr show`.

- **Exit 0**: HEAD's results passed. Go on.
- **No results for HEAD**: the branch changed since the checkpoint last ran. Run the before-PR checkpoint again, as step 5 of the `build` skill describes, with the spec's path (the latest results' `spec:` line has it when you weren't given it). Then run `factory before-pr show` again.
- **The results failed**: stop, and show the person the failed sections: the check's failures and each review's hard findings. A PR doesn't open on a failing check.

Done when `factory before-pr show` exits 0. Save what it printed to a file outside the repository: it's the PR's evidence.

## 3. Write the body

Start from the repo's PR template, `.github/pull_request_template.md`, in a file outside the repository. Fill in its prose sections, such as the summary and the merge danger, from the batch and the spec, in the glossary's words. Leave `## Evidence` and `## Batch` as they are: the next step fills them. Without a template, write a `## Summary` section only.

Write the closing lines, unchanged, to another file.

## 4. Open it

Push the branch with `git push -u origin HEAD`. Never force-push, and never rebase or bring the branch up to date with the default branch: the project's ruleset does that check, and `babysit` merges the default branch in when it's behind.

Then, from the project's root, run `open.js` from this skill's folder:

```sh
node <this skill's folder>/open.js --title "<the PR's title>" --body <body file> --results <results file> --closing <closing lines file>
```

It refuses results that aren't for HEAD or didn't pass. It writes the results under `## Evidence`, and under `## Batch` a `Spec:` line (CI's reviews read the spec from it; none when the results' spec is `none`) and the closing lines. Then it opens the PR with `gh` and prints its URL. When it can't, it says why and leaves the filled body in the body file: fix what it named and run it again.

Done when it prints the PR's URL.

## 5. Hand on to babysit

Give the person the PR's URL. Then start the `babysit` skill with it: it watches the PR until it's merged, closed or idle.
