# 12: The `code-review` override

**What to build:** Running `code-review` in a project runs the override, which receives the spec's path and calls `upstream-code-review` with it, in every supported agent. Without a spec, it runs the Standards axis only. See ADR 0001.

**Blocked by:** 07 (Pinned skills in the example project), 09 (The skill lint).

**Status:** ready-for-agent

- [ ] "Run code-review" invokes the override, which calls `upstream-code-review`, in Claude Code, Codex, OpenCode and Pi (A13)
- [ ] The Spec axis reviews against the spec it's given; with none, only the Standards axis runs
- [ ] It passes the skill lint

## Comments

- 2026-11-27: Built on branch `ticket-12-code-review-override`. `skills/code-review/SKILL.md` is an owned backbone skill: it takes the spec's path and the fixed point, and runs `upstream-code-review` with instructions that replace upstream's own search for a spec; with no spec, only the Standards axis runs and the Spec axis reports "no spec given". Its quoted brief is the `code-review` axis of `factory review` (read-only in Claude Code, so the brief reads `.agents/skills/upstream-code-review/SKILL.md` rather than invoking a skill). The CI review job now restores the skills and runs `factory review code-review` after `security`. It passes the skill lint.
- 2026-11-27: Trials, in this sandbox: (1) `claude -p "Run the code-review skill …"` in a checkout with the override and `upstream-code-review` under `.agents/skills/` and `.claude/skills/`: Claude Code loaded the person's own `~/.claude/skills/code-review` instead, so a personal skill shadows the project's override, as the shadowing rule warns. Not yet seen: the project override winning in Claude Code on a machine without that personal skill. (2) `factory review code-review --agent claude-code --base layers-v1` with no spec: the real Claude followed `upstream-code-review` from the brief, ran Standards only, and reported "## Spec: No spec given". Left for the user (the release trial, decision 21): Codex and Pi aren't installed here, and OpenCode can't start in the sandbox (it can't create `~/.local/share/opencode`); run "code-review" with and without a spec in each, outside the sandbox and without personal `code-review` skills.
- 2026-11-27: Open, for the user: the CI review job restores skills from the PR's own `skills-lock.json`, so a PR can change the `upstream-code-review` its own advisory review follows. The job is read-only and advisory, so this was left as is. ADR 0001 still says `code-review` finds specs "through the pack binding"; the spec's path is passed in instead (ADR 0003).
- 2026-11-30: Review fix, closing the open point above: the CI review job now restores the skills from the base branch's `skills-lock.json`, not the PR's, so a PR can't change the brief its own review follows. Without a lock on the base branch, the reviews run without the project's skills.
