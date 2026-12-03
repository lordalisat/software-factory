---
name: close-batch
description: "The Pocock pack's close role: make a built batch's closing changes on its branch and return the PR's closing lines. Use when open-pr has a batch ready for its PR."
---

# Close a batch

`open-pr` calls this once the batch passes the before-PR checkpoint, before it writes the PR body. You get the batch as `batch` returned it: ticket paths for a markdown tracker, issue numbers for GitHub.

From the project's root, run `close.js` from this skill's folder with the batch:

```sh
node <this skill's folder>/close.js .scratch/search/issues/03-filters.md .scratch/search/issues/04-paging.md
node <this skill's folder>/close.js '#12' '#14'
```

- **Markdown tickets**: it sets each ticket's `Status:` line to `resolved` (adding one under the title if there's none), ticks its acceptance checkboxes (`- [ ]` → `- [x]`), and prints each path. A ticket whose criteria the batch didn't all meet isn't resolved: leave it out of the batch you close, and say so.
- **GitHub issues**: it changes no files and prints `Closes #N` for each, so GitHub closes them when the PR merges into the default branch.

Commit the changed tickets on the batch's branch, with the batch's work. Return what it printed, unchanged: those are the PR's closing lines, and `open-pr` copies them into the PR body.

If it reports a ticket that doesn't exist, stop and say so; don't guess another path.
