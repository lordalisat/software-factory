# 24: The agent matrix

**What to build:** Before a release, one small change goes through `build` and `open-pr` to a PR in a scratch repo with each supported agent, scripted as far as the agents allow. The release notes record the result per agent. Run it for the first release.

**Blocked by:** 19 (`babysit`), 22 (`factory upgrade` and the scheduled upgrade PR).

**Status:** resolved

- [x] The trial covers Claude Code, Codex, OpenCode and Pi with the Pocock pack (A10) — scripted; the live run is left for a human, see below
- [x] The first release's notes record a result per agent — `RELEASE-NOTES.md` has the v0.1.0 section, each agent `pending` until the trial is run
- [x] A failing agent blocks the release, or leaves the supported list with a note

## Comments

- 2026-11-27: The trial covers interactive use in all four agents. Unattended runs are Claude Code only in v1 (ADR 0006, spec decision 23), so `factory run` isn't part of it.
- 2026-12-01: Built on branch `t24`. `scripts/agent-trial.js` (a maintainer tool, not shipped): `run --repo <scratch checkout> [--base <ref>] [<agent>…]` branches `trial/v<candidate>-<agent>` per agent, starts the agent interactively with the trial prompt (`build` on `.scratch/trial/`, then `open-pr`), and after the session checks the doctor, HEAD's before-PR results and the branch's PR (`gh pr view`), then records `- <agent>: pass|fail — <candidate>, <PR or what failed>` in `RELEASE-NOTES.md` under the release; `verdict` exits 1 unless every supported agent (`AGENT_NAMES`, src/headless.js) passed and any agent that failed and left the list has a note. The trial runs on a release candidate tag `vX.Y.Z-rc.N`, so the manifest now accepts `X.Y.Z-rc.N` and `factory upgrade` orders a candidate between the release before it and its own (the scheduled upgrade workflow already ignores candidate tags). `RELEASING.md` has the procedure and the one-time scratch repo; README and CONTRIBUTING point to it.
- Left for a human: running the trial for v0.1.0 — it needs a GitHub scratch repo, a pushed `v0.1.0-rc.1` tag, and the four agents installed and signed in, none of which this sandbox has — then `verdict` before tagging v0.1.0. Unverified: that `opencode --prompt <p>` and `pi <p>` start an interactive session with the prompt (`claude <p>` and `codex <p>` do).
- 2026-12-01 (review fixes, branch `review-fixes`): The code review flagged `gate` as a term the glossary avoids: `scripts/agent-trial.js gate` is now `verdict` (function, subcommand, tests, RELEASING.md and the comment above).
