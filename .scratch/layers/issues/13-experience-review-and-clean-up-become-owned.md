# 13: `experience-review` and `clean-up` become owned skills

**What to build:** `experience-review` and `clean-up` move into the backbone as owned skills, agent-neutral, reading the run contract (serve, seed, ui widths) instead of naming a project's scripts or ports.

**Blocked by:** 07 (Pinned skills in the example project), 09 (The skill lint).

**Status:** ready-for-agent

- [ ] Both pass the skill lint
- [ ] Neither names a script, folder or port; they read them from the manifest (A7)
- [ ] `experience-review` reviews the example's UI at the widths the run contract gives

## Comments

- 2026-11-27: Built on branch `ticket-13-experience-review`. `skills/experience-review/` splits like `spec-review`: `SKILL.md` is the caller's steps (pin the diff, stop when `run.ui` is `[]` or the diff touches no UI, start the reviewer, report under `## Experience`), and `REVIEW.md` is the reviewer's brief with the UX baseline. The reviewer reads `run.serve`, `run.serve-stop`, `run.seed` and `run.ui` from `factory.yaml`, walks each width in `run.ui` (height 800), and saves screenshots in a `mktemp -d` folder outside the repo instead of the personal version's scratch folder (A7). The browser is "one you can drive and screenshot, such as the `agent-browser` CLI", since `agent-browser` isn't pinned. `factory review experience-review [<spec-path>]` is a new axis: it may run commands (Claude Code `--allowedTools Read,Grep,Glob,Write,Bash`, Codex `--sandbox workspace-write` with network access), and CI skips it, since it serves the PR's code. **Decision**: no personal `clean-up` existed to start from, so `clean-up` is defined here as removing a session's footprint: stop the app with `run.serve-stop`, confirm its URL no longer answers, remove the temporary folders and untracked files the session made, keep the change. Left for the user: a real walk of the example's UI at 390 and 1280. This sandbox denies binding a port (`listen EPERM` from `./serve`), so the example couldn't be served here; Codex's network setting for `workspace-write` is also unverified.
