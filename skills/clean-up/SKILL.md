---
name: clean-up
description: "Leave the workspace as the session found it: stop the app the session served, and remove the temporary files it made. Use when a review or a build that ran the app ends, finished or not, or when the user asks to clean up."
---

The session's **footprint** is everything it started or made that isn't part of the change: a served app, its throwaway data, screenshots, scratch files. Clean-up removes the footprint and leaves the change alone.

## 1. Stop the app

Run `run.serve-stop` from the project's manifest, `factory.yaml`, from the project root. It stops what `run.serve` started, and is safe to run when nothing is serving. A project with no `run.serve` serves nothing: skip to step 2.

Then open the URL `run.serve` printed, when you have it. Done when it no longer answers. When it still does, name the process holding its port and leave it running: it may be someone else's.

## 2. Remove the footprint

- **Temporary folders** the session created outside the repository, such as a review's screenshot folder: remove each once whatever needed it (the PR's evidence, a report) has used it.
- **Untracked files** in the repository (`git status --short`): remove the ones the session created and the change doesn't need. Ask the person about any you didn't create.

Tracked changes are the change: keep them as they are.

Done when every item of the footprint is removed, or kept with a reason.

## 3. Report

One line each: what was stopped, what was removed, and what was kept and why.
