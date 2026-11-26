# 05: Upstream pins and the lock rule

**What to build:** A release lists the source and commit of every upstream skill it pins (including those installed under an `upstream-` name for an override), for the backbone, the factory and each pack. The doctor fails when a project's skills lock doesn't hold exactly the entries the manifest's release and pack list, or when an installed skill doesn't match its hash. See ADR 0001.

**Blocked by:** 01 (CLI skeleton and manifest validation).

**Status:** resolved

- [x] Each release carries the list of pinned skills with source, commit, install name and part
- [x] A lock entry missing, extra, or at another commit than the release lists fails the doctor, naming the skill
- [x] An installed skill whose content differs from the lock's hash fails the doctor

## Comments

- 2026-11-26: Implemented on branch `upstream-pins`, stacked on `accepted-exceptions`. The pins are `pins.yaml`, all from `mattpocock/skills` at `6f7f783`. Two rules: `skills lock` (entries against the pins) and `installed skills` (content against the lock's hashes; a skill not installed yet passes, since CI restores after the doctor). The hash is the skills CLI 1.9.0's `computeSkillFolderHash`, checked against it. Owned skills aren't in the pins yet: they'll join when the first one ships. `example/` gets a lock with real hashes; installing the skills there is ticket 07.
