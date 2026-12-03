---
name: implement
description: "The Pocock pack's implement role: build a batch's tickets, or the fixes a before-PR checkpoint or a PR's review asked for, test-first, and commit them, leaving the review to the before-PR checkpoint that follows. Use when implement-and-review runs the implement role."
---

# Implement

The Pocock pack's implement, with the upstream `implement` skill's steps carried here (credit: [mattpocock/skills](https://github.com/mattpocock/skills), `implement`, at 6f7f783). Upstream only a person may start it, so the factory can't wrap it ([ADR 0001](https://github.com/lordalisat/software-factory/blob/main/docs/adr/0001-upstream-skills-with-wrapping-overrides.md)). It changes one thing: it doesn't review its own work. `implement-and-review`, which runs this role for `build` and `babysit`, runs the whole before-PR checkpoint right after, and that checkpoint includes `code-review`.

## 1. Take the inputs

- **What to build**: a batch's tickets, or a list of fixes: a before-PR checkpoint's findings, failing checks with their cause, or the changes review comments asked for.
- **The spec's path**, when you're given one.

For a ticket reference, fetch the ticket from the issue tracker (`docs/agents/issue-tracker.md`) and state its title before you start. When a reference is ambiguous, ask.

## 2. Build it

1. Build test-first with the `tdd` skill where you can, at the seams you agreed.
2. As you go, run the typecheck and single test files often (`run.test-one` in `factory.yaml`), and the whole check (`run.check`) once at the end.
3. Commit the work to the current branch.

Don't run `code-review` when the work is done: the before-PR checkpoint reviews it next.

When the manifest, `factory.yaml`, has `run.seed` and the work adds a state a screen can show (a new kind of value, a new section, a new mark on a row), add it as a named state `run.seed` loads (`run.seed <state>`; `run.seed` alone lists them), in the same batch, so every later look at the app can open that state in one step.

For a list of fixes, make each item its own change: a behaviour gets its test first, and a fix with no behaviour to test, such as a lint failure, is made directly. Fix the cause, never the check.

When you need the person's answer, ask the one who ran this role and wait for it.

## 3. Look at the screens

Green tests rarely catch a broken layout, a dead end or a wrong empty state; only the running app shows them. So when `run.ui` lists widths and the work changes what a user sees (components, views, routes, styles, templates or UI text), look before you hand off:

1. Check a browser you can drive is available, such as the `agent-browser` CLI (`npm i -g agent-browser && agent-browser install`). When none is, say so in your report, with that way to get one, and skip the rest of this look.
2. Serve the app with `run.serve`. It starts with no data; open it at the `url:` line it prints, and sign in as its `login:` line says.
3. Open each screen the work touches, in a browser you can drive, once at each width in `run.ui`, in the states the work adds (loaded with `run.seed <state>` where it has them, `empty` included).
4. Fix what's visibly broken, as its own committed change, and look again.
5. Stop the app with `run.serve-stop`, also when you stop early.

It's a quick look, not a review: there's no report and no screenshots to keep. The before-PR checkpoint's `experience-review` judges the UI afterwards. When `run.ui` is empty or the work touches nothing a user sees, skip this step.

## 4. Report

Say what you built or fixed, with its commits, and each item you didn't do, with why. Name the screens you looked at in step 3, and at which widths, or that there were none.

Done when the work is committed on the current branch.
