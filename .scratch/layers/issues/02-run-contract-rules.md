# 02: Run contract rules

**What to build:** The doctor checks that every command in the run contract exists and is executable, and runs the pack binding's `criteria` command to confirm every spec the pack calls active has acceptance criteria. It doesn't run `check`.

**Blocked by:** 01 (CLI skeleton and manifest validation).

**Status:** ready-for-agent

- [ ] A run contract command that doesn't exist or isn't executable fails the doctor, naming the role and the command
- [ ] An active spec for which `criteria` prints nothing fails the doctor, naming the spec
- [ ] A failing `criteria` command fails the doctor with its output
- [ ] The doctor never runs `check`
