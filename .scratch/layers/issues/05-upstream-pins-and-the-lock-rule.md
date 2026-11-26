# 05: Upstream pins and the lock rule

**What to build:** A release lists the source and commit of every upstream skill it pins (including those installed under an `upstream-` name for an override), for the backbone, the factory and each pack. The doctor fails when a project's skills lock doesn't hold exactly the entries the manifest's release and pack list, or when an installed skill doesn't match its hash. See ADR 0001.

**Blocked by:** 01 (CLI skeleton and manifest validation).

**Status:** ready-for-agent

- [ ] Each release carries the list of pinned skills with source, commit, install name and part
- [ ] A lock entry missing, extra, or at another commit than the release lists fails the doctor, naming the skill
- [ ] An installed skill whose content differs from the lock's hash fails the doctor
