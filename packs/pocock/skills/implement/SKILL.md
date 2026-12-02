---
name: implement
description: "The Pocock pack's implement role: build a batch's tickets, or the fixes a before-PR checkpoint or a PR's review asked for, test-first, and commit them, leaving the review to the before-PR checkpoint that follows. Use when implement-and-review runs the implement role."
---

# Implement

The Pocock pack's override of `upstream-implement`, the upstream implement skill ([ADR 0001](https://github.com/lordalisat/software-factory/blob/main/docs/adr/0001-upstream-skills-with-wrapping-overrides.md)). It changes one thing: it doesn't review its own work. `implement-and-review`, which runs this role for `build` and `babysit`, runs the whole before-PR checkpoint right after, and that checkpoint includes `code-review`.

## 1. Take the inputs

- **What to build**: a batch's tickets, or a list of fixes: a before-PR checkpoint's findings, failing checks with their cause, or the changes review comments asked for.
- **The spec's path**, when you're given one.

## 2. Run the upstream skill

Run the `upstream-implement` skill with them. Where it can only be started by a person, read its `SKILL.md` among the project's installed skills and follow it instead. One step of it changes:

- **Don't run `code-review`** when the work is done. The before-PR checkpoint reviews it next.

Its other steps stand: test-first at the seams you agreed, the checks it runs as it goes, and committing to the current branch.

For a list of fixes, make each item its own change: a behaviour gets its test first, and a fix with no behaviour to test, such as a lint failure, is made directly. Fix the cause, never the check.

When you need the person's answer, ask the one who ran this role and wait for it.

## 3. Report

Say what you built or fixed, with its commits, and each item you didn't do, with why.

Done when the work is committed on the current branch.
