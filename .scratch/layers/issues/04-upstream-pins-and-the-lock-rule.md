# 04: Upstream pins and the lock rule

**What to build:** A factory version lists the source and commit of every upstream skill it pins (including those installed under an `upstream-` name for an override) and of each pack's tested version. The doctor fails when a project's skills lock doesn't hold exactly the entries the manifest's version lists, or when an installed skill doesn't match its hash. See ADR 0001.

**Blocked by:** 01 (CLI skeleton and manifest validation).

**Status:** ready-for-agent

- [ ] Each factory release carries the list of pinned skills with source, commit and install name
- [ ] A lock entry missing, extra, or at another commit than the manifest's version lists fails the doctor, naming the skill
- [ ] An installed skill whose content differs from the lock's hash fails the doctor
- [ ] The pin list includes the pack's tested version for each pack template
