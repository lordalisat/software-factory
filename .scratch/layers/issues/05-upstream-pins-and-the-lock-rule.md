# 05: Upstream pins and the lock rule

**What to build:** A release lists the source and commit of every upstream skill it pins (including those installed under an `upstream-` name for an override), for the backbone, the factory and each pack. The doctor fails when a project's skills lock doesn't hold exactly the entries the manifest's release and pack list, or when an installed skill doesn't match its hash. See ADR 0001.

**Blocked by:** 01 (CLI skeleton and manifest validation).

**Status:** resolved

- [x] Each release carries the list of pinned skills with source, commit, install name and part
- [x] A lock entry missing, extra, or at another commit than the release lists fails the doctor, naming the skill
- [x] An installed skill whose content differs from the lock's hash fails the doctor

## Comments

- 2026-11-26: Implemented on branch `upstream-pins`, stacked on `accepted-exceptions`. The pins are `pins.yaml`, all from `mattpocock/skills` at `6f7f783`. Two rules: `skills lock` (entries against the pins) and `installed skills` (content against the lock's hashes; a skill not installed yet passes, since CI restores after the doctor). The hash is the skills CLI 1.9.0's `computeSkillFolderHash`, checked against it. Owned skills aren't in the pins yet: they'll join when the first one ships. `example/` gets a lock with real hashes; installing the skills there is ticket 07.
- 2026-11-26: Trimmed the pins to what the flow uses and what those skills call (17 entries). Dropped `grill-me`, `improve-codebase-architecture`, `wait-what`, `teach`, `handoff` and `diagnosing-bugs`; spec decision 3 and ADR 0001 say why. `research` and `prototype` stay because `wayfinder` calls them, and `writing-for-agents` because `retro` does.
- 2026-11-26: `wayfinder`, with `research` and `prototype` which it calls, moved from the factory and backbone to the Pocock pack: it's a way to reach a spec, and its tracker operations come with the pack's setup. 12 pins in the backbone and factory, 6 in the pack.
- 2026-11-26: Packs now fill the factory's roles (ADR 0005), so `to-tickets`, `triage` and `implement` moved to the Pocock pack, and `implement-spec` was dropped. The factory pins nothing upstream: 7 backbone pins, 9 in the pack.
- 2026-11-27: Merged in PR #8.
