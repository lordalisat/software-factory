# Releasing

A release is a `vX.Y.Z` tag on `main`. Projects' scheduled upgrade workflow opens an upgrade PR for the newest such tag, so pushing it is the release. Before that, every supported agent tries the release (spec decision 21).

To try a fix on a project before any candidate, pin the project to the fix's commit instead: see [trying an unreleased fix](docs/adopting.md#trying-an-unreleased-fix).

## The agent trial

One small change goes through `build` and `open-pr` to a PR in a scratch repo, with each supported agent (`AGENTS` in `src/headless.js`: Claude Code, Codex, OpenCode and Pi), using the Pocock pack. It is interactive use: unattended runs are Claude Code only (ADR 0006), so `factory run` isn't part of it.

### Once: the scratch repo

A private GitHub repo that `factory init --pack pocock --agents claude-code,codex,opencode,pi` set up, with the ruleset init proposes, and one ready spec under `.scratch/trial/`: a spec and one `ready-for-agent` ticket for a small change, such as a function and its test. Every trial branches from its default branch, so the ticket stays ready there.

### Each release

1. Set `version` in `package.json` to a release candidate, `X.Y.Z-rc.N`, on `main`, and push the tag `vX.Y.Z-rc.N`. Projects' upgrade workflow ignores candidates.
2. In the scratch repo, run `factory upgrade` from the candidate (`npx --package=git+https://github.com/lordalisat/software-factory.git#vX.Y.Z-rc.N factory upgrade`), and merge that PR. Its checks passing is part of the trial.
3. From this repo at the candidate, with the agents installed and signed in:

   ```sh
   node scripts/agent-trial.js run --repo <scratch checkout>
   ```

   For each agent it creates `trial/vX.Y.Z-rc.N-<agent>` from the scratch repo's `origin/HEAD`, starts the agent with the trial's prompt, and hands you the session. Answer what `build` and `open-pr` ask, as a person would; end the session once the PR is open, or once the agent can't go on. It then checks the doctor passes, HEAD's before-PR results passed and the branch has a PR, and records `- <agent>: pass|fail — <candidate>, <PR or what failed>` under `## vX.Y.Z` in `RELEASE-NOTES.md`. Name agents after the flags to try only those.
4. Add to an agent's line what you saw that the checks can't, such as a skill the agent didn't find or a step it skipped.
5. When an agent failed: fix it and go again from step 1 with the next candidate, or take the agent off the supported list (its entry in `src/headless.js`, its adapter and its mentions in the README and `docs/reference.md`) and say why in its line.
6. Set `version` to `X.Y.Z`, then `node scripts/agent-trial.js verdict`. It exits 1, naming why, until every supported agent passed and any agent that failed has left the list with a note.
7. Close the trial PRs, commit the version and the notes to `main`, and push the tag `vX.Y.Z`. If projects must change something, `UPGRADING.md` has a section for it.

An agent joins the supported list when someone who uses it offers to run its trial.
