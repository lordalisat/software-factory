---
name: code-review
description: "Review a branch's diff on two axes: Standards (does it follow the project's documented standards?) and Spec (does it do what the spec asked?). Takes the spec's path; with none, only the Standards axis runs. Use in the before-PR checkpoint, or when the user wants a branch, a PR or work in progress reviewed."
---

The factory's override of `upstream-code-review`, the upstream two-axis review. It changes one thing: the Spec axis reviews against the spec it's handed, instead of searching for one or asking.

## 1. Take the inputs

- **The spec's path**: whoever calls this skill passes it. With none, there's no spec: don't search for one or ask. Only the Standards axis runs.
- **The fixed point**: the one you were given; with none, the default branch (`origin/HEAD`).

## 2. Run the upstream review

Run the `upstream-code-review` skill with the fixed point, and with these instructions in place of its own search for a spec:

- With a spec's path, the Spec axis reviews against that spec.
- Without one, run only the Standards axis, and report the Spec axis as "no spec given".

It starts each axis in a fresh context: a sub-agent where the agent has them. Start each axis's sub-agent as the `reviewer` agent where your agent supports agent types: it reads and runs, and can't edit. An agent without them runs `factory review code-review [<spec-path>]` instead, which runs the brief below in a fresh headless session. A session that `factory review` started is already that fresh context: run the brief there.

In CI, `factory review code-review` runs the same brief headless, with the spec from the PR's `Spec:` line, and posts its report as a PR comment. It's advisory and never blocks a merge.

## 3. Report

Return the upstream report unchanged: its `## Standards` and `## Spec` headings, beside the other reviews' headings rather than merged into them, and its summary line.

## The brief

"Review `git diff <fixed-point>...HEAD` by following the `upstream-code-review` skill: read `.agents/skills/upstream-code-review/SKILL.md` and run its process with `<fixed-point>` as the fixed point. Two things replace its own steps. The spec: when your input names one, it's the spec for the Spec axis; when it names none, run only the Standards axis and report the Spec axis as "no spec given", without searching for a spec or asking for one. Fresh contexts: you're already in one, so run the axes here one after the other, finishing the Standards report before you read the spec, instead of starting sub-agents. Nobody will answer a question: where the skill says to ask, say what you'd have asked in the report instead."
