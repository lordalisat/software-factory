# 06: Pinned skills in Chores

**What to build:** Chores installs its skills per project, pinned: the upstream skills (including the renamed `upstream-` copies), the factory's own skills, and the Pocock pack, in the agent-neutral project skills folder, mirrored for Claude Code. Its devcontainer restores them, and CI runs a frozen restore. The factory skills leave the author's personal folders.

**Blocked by:** 04 (Upstream pins and the lock rule), 05 (The CI gate).

**Status:** ready-for-agent

- [ ] Chores' lock matches the manifest's factory version, and the doctor's lock rule passes
- [ ] Claude Code sees the same skills as Codex, OpenCode and Pi; a mirror that differs fails the doctor
- [ ] Opening Chores' devcontainer restores the skills with no other install (part of A1)
- [ ] CI runs a frozen restore and fails when installed skills differ from the lock
- [ ] The factory and pack skills are gone from the author's personal skills folders
