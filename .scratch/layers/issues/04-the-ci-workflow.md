# 04: The CI workflow

**What to build:** A workflow template that fetches this repo at the manifest's release with a read-only token and `npx --allow-git=root`, then runs the doctor and the project's `check`. A sandbox GitHub repo (`factory-sandbox`, a copy of `example/`, created by the user) gets a copy, and its ruleset requires the job and up-to-date branches, so a failing PR can't merge, whoever wrote it. The doctor checks that the copy matches the pinned release's template. See ADR 0002.

**Blocked by:** 03 (Accepted exceptions, and the example project).

**Status:** resolved

- [ ] The workflow fetches the private repo with a token secret and runs `factory doctor` and the run contract's `check`
- [ ] A workflow copy that differs from the pinned release's template fails the doctor
- [ ] The sandbox's ruleset requires the job on the default branch, and requires branches to be up to date
- [ ] A sandbox PR with a failing `check` can't merge (A3)
- [ ] The job needs no agent and no API key

## Comments

- 2026-11-27: Built on branch `ticket-04-the-ci-workflow`. The template is `templates/factory.yml` (shipped in the package's `files`); a project's copy lives at `.github/workflows/factory.yml`, and `example/` has one. Its job, `factory`, reads the release from `factory.yaml` with `yq`, so the template is the same for every project. It passes `FACTORY_TOKEN` to git for one step only, through `GIT_CONFIG_*` environment variables, runs `npx --allow-git=root --package=git+https://github.com/lordalisat/software-factory.git#v<release> factory doctor`, then runs `run.check` even when the doctor fails, so both report. Checkout uses `fetch-depth: 0` for the accepted exceptions rule. New conformance rule `CI workflow`: the copy must equal the running release's template byte for byte (missing or different fails, with a fix); it can be excused. Not run on GitHub yet. Left for the user, for the sandbox criteria (ruleset, A3):
  1. Create the private repo `factory-sandbox` with the contents of `example/` at its root, including `example/.github/`.
  2. Create a fine-grained token with read-only Contents access to `lordalisat/software-factory`, and add it to the sandbox as the Actions secret `FACTORY_TOKEN`.
  3. Open a PR so the `factory` job runs once (a ruleset can only require a check GitHub has seen), and confirm it passes. If it fails at the `npx` step, the likely suspects are the `--allow-git` flag on the runner's npm and the token's access.
  4. Add a branch ruleset on the default branch: require status check `factory`, require branches to be up to date before merging, no bypass list, and block force pushes.
  5. A3: open a PR that makes `./check` fail (for example a failing assert in `test/page.test.js`) and confirm GitHub blocks the merge.
- 2026-12-02: The factory repo is now public, so `FACTORY_TOKEN` and the `GIT_CONFIG_*` rewrite are gone from both workflow templates; CI fetches the factory and its owned skills without a token (ADR 0002 update).
