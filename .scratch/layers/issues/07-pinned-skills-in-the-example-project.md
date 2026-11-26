# 07: Pinned skills in the example project

**What to build:** The example project (and the sandbox) installs its skills per project, pinned: the backbone and factory skills (including the renamed `upstream-` copies) and the Pocock pack, in the agent-neutral project skills folder, mirrored for Claude Code. Its devcontainer restores them, and the sandbox's CI runs a frozen restore.

**Blocked by:** 04 (The CI workflow), 06 (The Pocock pack template).

**Status:** ready-for-agent

- [ ] The example's lock matches the manifest's release and pack, and the doctor's lock rule passes
- [ ] Claude Code sees the same skills as Codex, OpenCode and Pi; a mirror that differs fails the doctor
- [ ] Opening the example's devcontainer restores the skills with no other install (part of A1)
- [ ] CI runs a frozen restore and fails when installed skills differ from the lock
