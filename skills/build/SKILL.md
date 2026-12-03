---
name: build
description: "Take a batch from a ready spec to its PR: agree the batch, check the spec is ready, have implement-and-review build it until the before-PR checkpoint is clean, then hand it to open-pr. Use when the user wants to build a spec's next batch, or hands you a batch to build."
---

# Build a batch

`build` keeps the order of the checkpoints around one **batch**. The project's pack does the rest through its **roles**: next batch, implement, close and, optionally, spec check. `build` runs next batch and spec check itself; `implement-and-review` runs implement until the before-PR checkpoint is clean, and `open-pr` runs close. You call them, the checkpoints judge, and the person decides.

`factory` below is the CLI at the release the project's manifest, `factory.yaml`, pins: `npx -y --allow-git=root 'github:lordalisat/software-factory#<ref>'`, where `<ref>` is `v<factory>`, with `<factory>` from the manifest, or `<factory>` itself when it's a commit sha. Run it from the project's root.

## 1. Read the roles, and refuse while a skill is shadowed

Run `factory roles`. It prints a `<role>: <skill>` line for each role the pack fills, read from the pinned release's template of the manifest's pack. "Run the next-batch role" below means run the skill on its `next-batch:` line.

Then run `factory find-shadowed` with every skill this build uses or hands on to: each role's skill, and `build`, `spec-review`, `implement-and-review`, `code-review`, `upstream-code-review`, `experience-review`, `security-review`, `clean-up` and `open-pr`. When it exits 1, stop and show the person its output: it names each shadowed skill, the personal folder it's in, and the fix. A personal copy would run in place of the project's.

Done when you have the roles and none of the skills is shadowed.

## 2. Agree the batch

- **Handed a batch** (its spec's path and its tickets, issues or change): whoever handed it agreed to it. Go on.
- **Otherwise**: ask the person for the spec's path when you don't have it. Run the next-batch role with it and show the person its proposal: the batch, its description and what it left out. Ask whether to build that batch. Go on only on a yes. On a no, ask what to change, run the role again with that, and ask again. When it proposes no batch, report its reason and stop.

Done when the person has said yes to this batch. Keep the spec's path and the batch: every later step uses them.

## 3. Check the spec is ready

1. When the roles include `spec-check`, run it with the spec's path. When it fails, stop and show the person what it found.
2. Run the `spec-review` skill with the spec's path. On **fail**, stop before writing any code and show the person its verdict block: its findings are what the spec needs before building can start.

Done when `spec-review` passes.

## 4. Implement and review

Start a branch for the batch from the default branch, unless you're on the batch's own branch already. Run the `implement-and-review` skill with the batch and the spec's path. It runs the implement role, then the before-PR checkpoint until it's clean, and puts the implement role's questions to the person (or, with no one at the keyboard, ends with the question).

Done when it reports the checkpoint clean. When it stopped instead, on a question or at its cycle limit, stop too, ending with its `question: ` line when it gave one.

## 5. Hand on

Finish with the `open-pr` skill, giving it the spec's path and the batch. It runs the close role, and opens the PR from HEAD's before-PR results.
