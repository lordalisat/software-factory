# 18: `factory upgrade` and the scheduled upgrade PR

**What to build:** `factory upgrade` moves a project's manifest version, its lock entries and its workflow copy together. A scheduled workflow in each project opens that change as a PR when a new factory version is released, including one that only bumps an upstream pin.

**Blocked by:** 16 (`factory init` / `setup-factory` with the Pocock pack).

**Status:** ready-for-agent

- [ ] After `factory upgrade`, the doctor passes at the new version
- [ ] A release reaches Chores as a PR moving the manifest, the lock and the workflow copy together (A8)
- [ ] A major version's PR includes the release's notes on what the project must change
