---
name: clean-up
description: "Leave the workspace tidy: at the end of a session, stop the app it served and remove its temporary files; after a PR is merged, remove the merged worktrees and branches, stopping what each served. Use when a review or a build that ran the app ends, finished or not, when a PR is merged, or when the user asks to clean up, or to clean up worktrees or branches."
---

`factory` below is the CLI as the `build` skill describes it. Run it from the project's root.

Clean-up has two moments. Do the one that fits, or both when a session ends on a merged PR.

## At the end of a session

The session's **footprint** is everything it started or made that isn't part of the change: a served app, its throwaway data, screenshots, scratch files. Clean-up removes the footprint and leaves the change alone.

### 1. Stop the app

Run `factory clean-up --session`. It runs `run.serve-stop` from the manifest, `factory.yaml`, in this checkout, which stops what `run.serve` started here, and says when the project serves nothing.

When it fails, report its output. Otherwise open the URL `run.serve` printed, when you have it. Done when it no longer answers. When it still does, name the process holding its port and leave it running: it may be someone else's.

### 2. Remove the footprint

- **Temporary folders** the session created outside the repository, such as a review's screenshot folder: remove each once whatever needed it (the PR's evidence, a report) has used it.
- **Untracked files** in the repository (`git status --short`): remove the ones the session created and the change doesn't need. Ask the person about any you didn't create.

Tracked changes are the change: keep them as they are.

Done when every item of the footprint is removed, or kept with a reason.

## After a merge

Run `factory clean-up`, from any checkout. It fetches, then removes each worktree whose branch is merged, by a merge commit or a merged PR, running `run.serve-stop` in it first, and deletes its branch. It deletes merged local branches that are gone on GitHub, and fast-forwards the default branch when the main checkout is on it and clean. It keeps a worktree that's locked or has uncommitted changes, and never deletes unmerged work. Run `factory clean-up -n` first when the person wants to see the plan.

It keeps the worktree you run it from. When that one is merged and you're done in it: run `factory clean-up --session` there, leave the worktree and remove it the way your agent leaves its worktrees, then run `factory clean-up` from the main checkout.

Its report says why it kept each worktree or branch. Pass each on to the person; don't force what it refused. When it reports a worktree whose folder is gone, what it served may still run: name it to the person, and stop nothing yourself.

## Report

One line each: what was stopped, what was removed, and what was kept and why.
