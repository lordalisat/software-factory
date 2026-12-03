---
name: spec-review
description: The spec-ready checkpoint. Judges whether a spec has what's needed to build from, and answers pass or fail with findings. Use before building from a spec, or when asked whether a spec is ready.
---

The spec-ready checkpoint: a reviewer with a **fresh context** judges whether the spec at a given path is ready to build from, and answers pass or fail with findings.

## 1. Take the spec's path

The spec's path is the input: whoever calls this skill passes it. When nobody did, ask the person for it.

## 2. Hand the review to a fresh context

The reviewer starts from only the spec's path and [`REVIEW.md`](REVIEW.md), so what was said while writing the spec can't fill its gaps. Start it in a fresh context: a sub-agent where the agent has them, otherwise `factory review spec-review <spec-path>`, which runs it in a fresh headless session. Start the sub-agent as the `reviewer` agent where your agent supports agent types: it reads and runs, and can't edit.

Give the reviewer this brief, with the path filled in: "Review the spec at `<spec-path>` by following `REVIEW.md` in the `spec-review` skill's folder. Return its verdict block and nothing else."

Done when the reviewer's verdict block is back.

## 3. Answer

Return the verdict block unchanged to whoever called the checkpoint. On fail, its findings are what the spec needs before building starts.
