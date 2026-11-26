# 07: The shadowing rule

**What to build:** The doctor warns locally when any supported agent's personal skills folder has a skill with the name of any skill in the project's lock: factory skills, overrides, renamed upstream skills and pack skills.

**Blocked by:** 04 (Upstream pins and the lock rule).

**Status:** ready-for-agent

- [ ] Each of the five personal folders (Claude Code, the shared agents folder, OpenCode, Pi) is scanned
- [ ] A shadowing skill produces a warning naming the skill, the folder and the fix
- [ ] Shadowing warns but never fails the doctor, and CI (with no personal folders) isn't affected
- [ ] A personal skill with a name not in the lock causes no warning
