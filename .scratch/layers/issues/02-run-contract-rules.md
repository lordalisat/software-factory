# 02: Run contract rules

**What to build:** The doctor checks that every command in the run contract exists and is executable. It doesn't run them, and never runs `check`. (Re-cut on 2026-11-26: the acceptance criteria rule and `pack.active` left with ADRs 0003 and 0004.)

**Blocked by:** 01 (CLI skeleton and manifest validation).

**Status:** ready-for-agent

- [ ] A run contract command that doesn't exist or isn't executable fails the doctor, naming the role and the command
- [ ] A command naming a program is found on PATH; a command naming a path is found in the project
- [ ] The doctor never runs `check`
- [ ] The manifest has no pack binding: `pack` holds the pack's name and version, and the run contract has no `covered`
