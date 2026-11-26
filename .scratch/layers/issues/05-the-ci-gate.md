# 05: The CI gate

**What to build:** A workflow template that fetches the factory at the manifest's tag with a read-only token, then runs the doctor and the project's `check`. Chores gets a copy, and its ruleset requires the job and up-to-date branches, so a failing PR can't merge, whoever wrote it. The doctor checks that the copy matches the pinned version's template. See ADR 0002.

**Blocked by:** 03 (Accepted exceptions, proven on Chores).

**Status:** ready-for-agent

- [ ] The workflow fetches the private factory with a token secret and runs `factory doctor` and the run contract's `check`
- [ ] A workflow copy that differs from the pinned version's template fails the doctor
- [ ] Chores' ruleset requires the job on the default branch, and requires branches to be up to date
- [ ] A Chores PR with a failing `check` can't merge
- [ ] The job needs no agent and no API key
