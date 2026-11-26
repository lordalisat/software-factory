# 22: `factory upgrade` and the scheduled upgrade PR

**What to build:** `factory upgrade` moves a project's manifest release, its lock entries and its workflow copy together. A scheduled workflow in each project opens that change as a PR when a new release comes out, including one that only bumps an upstream pin.

**Blocked by:** 20 (`factory init` and `setup-factory` with the Pocock pack).

**Status:** ready-for-agent

- [ ] After `factory upgrade`, the doctor passes at the new release
- [ ] A release reaches the sandbox as a PR moving the manifest, the lock and the workflow copy together (A8)
- [ ] A major version's PR includes the release's notes on what the project must change
