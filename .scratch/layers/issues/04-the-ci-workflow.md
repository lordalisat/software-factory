# 04: The CI workflow

**What to build:** A workflow template that fetches this repo at the manifest's release with a read-only token and `npx --allow-git=root`, then runs the doctor and the project's `check`. A sandbox GitHub repo (`factory-sandbox`, a copy of `example/`, created by the user) gets a copy, and its ruleset requires the job and up-to-date branches, so a failing PR can't merge, whoever wrote it. The doctor checks that the copy matches the pinned release's template. See ADR 0002.

**Blocked by:** 03 (Accepted exceptions, and the example project).

**Status:** ready-for-agent

- [ ] The workflow fetches the private repo with a token secret and runs `factory doctor` and the run contract's `check`
- [ ] A workflow copy that differs from the pinned release's template fails the doctor
- [ ] The sandbox's ruleset requires the job on the default branch, and requires branches to be up to date
- [ ] A sandbox PR with a failing `check` can't merge (A3)
- [ ] The job needs no agent and no API key
