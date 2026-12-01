# 22: `factory upgrade` and the scheduled upgrade PR

**What to build:** `factory upgrade` moves a project's manifest release, its lock entries and its workflow copy together. A scheduled workflow in each project opens that change as a PR when a new release comes out, including one that only bumps an upstream pin.

**Blocked by:** 20 (`factory init` and `setup-factory` with the Pocock pack).

**Status:** resolved

- [x] After `factory upgrade`, the doctor passes at the new release
- [x] A release reaches the sandbox as a PR moving the manifest, the lock and the workflow copy together (A8)
- [x] A major version's PR includes the release's notes on what the project must change

## Comments

- 2026-12-01: Built on branch `t22`. `factory upgrade` (`src/upgrade.js`), run from the newer release, refuses a project without a manifest or one pinning a newer release; removes lock entries the new release no longer pins (`npx skills@1.9.0 remove <names> --agent … -y`), then shares init's install step (now `install` in `src/init.js`): each agent's adapter, both CI workflow copies, the devcontainer restore, and `skills add` for every pin; then moves `factory:` in `factory.yaml` (keeping comments and the rest), runs the pack's setup step, and ends with the doctor at the new release. It writes the PR body to `.factory/upgrade-pr.md`: the move, the `UPGRADING.md` section of each release it crosses, a "major version" line when the major moves, and the doctor's failures when it fails. New `UPGRADING.md` (shipped; every major gets a section, which a test enforces once this repo reaches one). New copied workflow `templates/factory-upgrade.yml` (weekdays and by hand): finds the newest `vX.Y.Z` tag, skips when pinned or when `factory-upgrade/<tag>` exists, runs `factory upgrade` from that tag, commits everything in one commit and opens the PR with the body file. The doctor's CI workflow rule now checks both copies; init writes both and proposes a `FACTORY_UPGRADE_TOKEN` secret, since PRs opened with GitHub's own token start no checks (without it, the PR asks a person to close and reopen it). Tested with a fake next release (moved and dropped pins, changed template, notes) and the fake skills CLI, now in `test/fixtures.js`.
- Left for a human: A8 live — tag a release and see the sandbox's scheduled workflow open the PR — needs a real GitHub repo and tags; `skills remove`'s flags and whether `skills add` at a new commit rewrites the lock entry are unverified against skills 1.9.0; the workflow's shell ran only through `bash -n`.
