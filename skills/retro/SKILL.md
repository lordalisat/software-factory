---
name: retro
description: "Run a retrospective on a coding session or a run, and route each finding to its part: the project's own standards, checks or scripts, or an issue on the software factory for the pack, the factory or the backbone. Use when the user asks for a retro or a retrospective."
---

# Retro

The factory's override of the upstream `retro`: `upstream-retro` finds what to improve, and this skill decides where each improvement belongs, then sends it there.

## 1. Run `upstream-retro`

Run the `upstream-retro` skill by name, passing on what you were given: a session, or a run's digest and findings from `factory retro <run>`. Some agents only let a person start it; then read its `SKILL.md` in the project's skills folder (`.agents/skills/upstream-retro/SKILL.md`) and follow its steps. Stop before its last step, presenting the candidates: you present them in step 3.

## 2. Route each candidate to its part

Ask of each: is this only about this project, or would any project using the same pack, factory or backbone hit it?

- **project**: something only this project needs. It goes into the project's coding standards, its `check` (a lint rule, a test), its scripts or its docs, as `upstream-retro` advises.
- **pack**: how specs get written and work gets cut, batched, built and closed: the pack's skills and its setup. Name the pack (`factory.yaml`'s `pack`).
- **factory**: the process from a ready spec to a merged PR: the order of the checkpoints, `build`, `open-pr`, `babysit`.
- **backbone**: assurance and tools: the reviews and checkpoints (`spec-review`, `code-review`, `security-review`, `experience-review`), the doctor, the CI workflow, the `factory` CLI, the skills the release pins, and this skill.

Handed a run's material, look across its batches too: a finding that recurs in several batches is a lint rule or standard for the **project**; a finding a person or external tool raised on a PR that the before-PR reviews missed is a gap in a review skill, for the **backbone**; a review finding the person dismissed is noise, for the **backbone**; a question the person answered that the spec should have is for the **pack**.

A fix that would edit a skill the project's `skills-lock.json` pins, or the copied CI workflow, isn't the project's: those are restored from the release, so an edit is lost and fails the doctor. Route it to the part that ships it. A gap in an upstream skill goes to the part that pins it, proposing an override or an upstream change.

## 3. Present the findings

List them, the ones that matter most first, each with its part and where it goes:

```
1. <the finding, in one or two lines>
   part: project | pack (<name>) | factory | backbone
   goes to: <the project file, check or script> | an issue on the software factory
```

Ask the person which to act on. Make the agreed project changes; for the rest, go on to step 4. When you were told to file without asking, file every pack, factory and backbone finding.

## 4. File the pack, factory and backbone findings

Write each to its own file, in the shape `CONTRIBUTING.md` in the software factory asks for:

```markdown
# <a title naming the problem>

**Part**: backbone
**Project**: <the repo, with a link to the PR, session or commit when there is one>
**What happened**: <what you saw, and what you expected instead>
**Evidence**: <output, a quote from a review, or the steps that show it>
**Proposed change**: <what to change in the pack, factory or backbone>
```

The issue is read by everyone with access to the software factory: quote only the evidence the finding needs, and never a secret. Then, from the project's root:

```sh
node <this skill's folder>/finding.js <finding file>
```

It opens a `needs-triage` issue on the software factory with `gh` and prints its link. Where `gh` is missing or can't open it, it prints the issue ready to paste, with the page to paste it on: show that to the person, unchanged. It refuses a finding with a field missing or a part that isn't the pack, factory or backbone; fix the file and run it again.

End with the list from step 3, each `goes to:` now the changed file, the issue's link, or "printed to paste".
