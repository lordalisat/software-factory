# 07: Pinned skills in the example project

**What to build:** The example project (and the sandbox) installs its skills per project, pinned: the backbone and factory skills (including the renamed `upstream-` copies) and the Pocock pack, in the agent-neutral project skills folder, mirrored for Claude Code. Its devcontainer restores them, and the sandbox's CI runs a frozen restore.

**Blocked by:** 04 (The CI workflow), 06 (The Pocock pack template).

**Status:** ready-for-agent

- [ ] The example's lock matches the manifest's release and pack, and the doctor's lock rule passes
- [ ] Claude Code sees the same skills as Codex, OpenCode and Pi; a mirror that differs fails the doctor
- [ ] Opening the example's devcontainer restores the skills with no other install (part of A1)
- [ ] CI runs a frozen restore and fails when installed skills differ from the lock

## Comments

- 2026-11-27: Built on branch `ticket-07-pinned-skills`.
  - **Owned skills are in the lock.** A project locks the release's owned skills (`skills/*`, and its pack's `packs/<pack>/skills/*`) from `lordalisat/software-factory` at the release's tag (`ref: v0.1.0`), as `npx skills add lordalisat/software-factory@v0.1.0 --skill <name> --full-depth` records them. The doctor's `skills lock` rule checks each one's source, ref, and `computedHash` against the hash of the release's own folder; it doesn't check `commit`, which the release can't know about itself. `example/skills-lock.json` now holds 20 entries (16 upstream, 4 owned). The hash matches what the skills CLI 1.9.0 records (I checked `close-batch` with a local `skills add`).
  - **Mirror rule.** New conformance rule `skills mirror` (after `installed skills`, excusable). When the manifest lists `claude-code`, each lock skill installed under `.agents/skills/` must be in `.claude/skills/` with the same content, and none may be there alone. The skills CLI mirrors as links (`.claude/skills/x -> ../../.agents/skills/x`), which pass.
  - **Restore.** The example gitignores `.agents/skills/` and `.claude/skills/`. `example/.devcontainer/devcontainer.json` runs `npx --yes skills@1.9.0 install --frozen-lockfile --agent claude-code codex opencode pi` after create. The CI template has a new step between the doctor and the check: the same frozen restore, with `FACTORY_TOKEN` passed to git the same way as the doctor step, so the private owned skills can be fetched. The skills CLI is pinned at 1.9.0.
  - **Not verified here:** the restore couldn't run in this sandbox, because git clone is denied, so neither the devcontainer nor the frozen restore has run for real. Docker wasn't tried.
  - **Left for the user:**
    1. **A release tag holding the owned skills.** `v0.1.0` predates `skills/` and `packs/`, so restoring the owned entries at `ref: v0.1.0` fails until a release that contains them is tagged, and the example's (and sandbox's) `factory` version and owned lock entries move to it (`factory upgrade`, ticket 22, or by hand). Until then the frozen restore fails on those four skills in CI and in the devcontainer.
    2. **Sandbox:** copy this branch's `example/` (including `.devcontainer/`, `.gitignore`, the new `.github/workflows/factory.yml` and `skills-lock.json`) into `factory-sandbox`. Open its devcontainer and confirm `.agents/skills/` and `.claude/skills/` are filled with no other install (A1). Your git credentials must reach the container for the owned skills; VS Code forwards them.
    3. **CI:** open a sandbox PR and confirm the `skills restore` step passes. Then push a PR that changes one `computedHash` in `skills-lock.json` and confirm the step fails.
- 2026-11-30: Review fix: the CI template's frozen restore now runs first, before the doctor, so the `installed skills` and `skills mirror` rules see the installed skills; then the doctor, then the check.
