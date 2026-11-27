# 15: Session hooks per agent

**What to build:** Opening a session on a project runs the doctor in each agent that has session hooks, through each agent's adapter, once the person trusts the hook where the agent requires it.

**Blocked by:** 07 (Pinned skills in the example project).

**Status:** ready-for-agent

- [ ] Claude Code, Codex, OpenCode and Pi each run `factory doctor` at session start in the example project
- [ ] A failing doctor shows its lines at the start of the session and doesn't block it
- [ ] The hooks are agent adapters; the skill lint doesn't flag them

## Comments

- 2026-11-27: Built on branch `ticket-15-session-hooks`. The adapters' sources are in `adapters/<agent>/` (outside the skill lint's folders, and in package.json `files` for `factory init`), and `example/` holds byte-for-byte copies (a test checks it): `.claude/settings.json` and `.codex/hooks.json` (a `SessionStart` command hook each, no matcher), `.opencode/plugins/factory-doctor.ts` (on `session.created`, a toast) and `.pi/extensions/factory-doctor.ts` (on `session_start`, not on `reload` or without a UI, a notification). Each runs `npx -y --allow-git=root github:lordalisat/software-factory#v<factory: from factory.yaml> doctor --session-start`, a new flag that prints only the `✗` and `!` lines, as the JSON Claude Code and Codex read (`systemMessage` shown to the person, `hookSpecificOutput.additionalContext` to the agent), prints nothing when all pass, and always exits 0. Formats checked against current docs: Claude Code hooks reference, Codex hooks (learn.chatgpt.com/docs/hooks: `.codex/hooks.json` loads only in a trusted project and each hook only after review in `/hooks`, by hash), OpenCode's plugin docs at the installed tag v1.19.6 (the V1 `export const X = async ({ client, directory }) => ({ event })` form and `client.tui.showToast`; OpenCode 2's `Plugin.define` API is still beta and isn't targeted), and Pi's extensions doc (`.pi/extensions/` loads only after the project is trusted; `ctx.ui.notify(msg, "info"|"warning"|"error")`).
- 2026-11-27: Tried live: **Claude Code** 2.1.329, `claude -p` in `example/` with `npx` stubbed to this checkout's CLI: the hook ran (`SessionStart:startup`, exit 0, outcome success) and the agent quoted the first warning line from its context. Not tried live, left for the user: how the `systemMessage` looks in Claude Code's interactive TUI; **Codex** and **Pi** (not installed here), including trusting the hook (`/hooks`) and the project; **OpenCode** (installed, but it can't start in this sandbox: `EEXIST` creating `~/.local/share/opencode`). The OpenCode and Pi adapters are tested in-process with fake `client` and `pi` objects, the Claude Code and Codex commands under `sh` with a stub `npx`. A real run also needs the release tag fetchable by `npx` (read access to the repo), which these tests stub out. Not built: `factory init` writing or merging these files (ticket 20); `example/` still has no `AGENTS.md` and one-line `CLAUDE.md` (decision 18).
