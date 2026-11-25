# The factory's layers

Drafted 2026-11-25; not grilled yet. Every decision is a proposal, with the alternative it beats. Grill it, then cut tickets from Slices.

## Why

The agent-driven process built on Chores (12–24 Nov: 26 PRs in about 19 active hours) works, but it lives in one repo and on one machine. Its PR checklist sits in Chores' `AGENTS.md`, its run commands (`./check`, `./serve`, `./seed`) are Chores scripts the skills assume, its planning is tied to one method (the Pocock skills), and its skills are installed in one person's `~/.agents`. A collaborator who clones Chores gets none of the skills. Nothing stops them, or their agent, from skipping the process.

The factory makes the process portable and shared:

- what's about *how we work and improve* is owned here;
- *how a project plans and builds* is chosen per repo;
- every repo **declares and pins** the factory it uses, so everyone working on it, person or agent, gets the same tools at the same version;
- conformance is **checked by CI**, so the structure holds even for someone who never runs an agent.

## Terms

- **Factory**: this repo; its skills, CLI, CI workflow and templates, released as versions.
- **Workflow pack**: the planning and implementation method a repo uses (the Pocock planning skills, OpenSpec, or another).
- **Manifest**: `factory.yaml` at a repo's root: the factory version, the pack, the run contract and the workflow adapter.
- **Run contract**: the manifest's `commands`: how to check, serve, seed and test the repo.
- **Workflow adapter**: the manifest's `workflow`: where specs, acceptance criteria and work items are.
- **Doctor**: `factory doctor`, the conformance check.
- **Ship**: the one gate from finished work to a PR.

## Decisions

### Layers

1. **Three places, by who owns the change.**

   | Layer | Where | Contains |
   |---|---|---|
   | Factory | this repo, pinned per repo | factory skills, the `factory` CLI, the CI workflow, stack and pack templates |
   | Workflow pack | per repo, pinned in its `skills-lock.json` (or the method's own install, `openspec init`) | planning and implementation |
   | Project | the repo | `GLOSSARY.md`, `docs/adr/`, `CODING_STANDARDS.md`, specs, the manifest |

   Personal tooling (nono profiles, editor and shell setup, personal extra skills) stays in each person's dotfiles and is never required.

2. **Factory skills**:
   - Taken from upstream, pinned through the factory's own lock: `grilling`, `grill-me`, `retro`, `writing-for-agents`, `domain-modeling`, `research`, `prototype`, `diagnosing-bugs`, `codebase-design`, `improve-codebase-architecture`, `wait-what`, `teach`, `handoff`, `tdd`.
   - Owned here: `code-review`, `experience-review`, `ship`, `clean-up`, `setup-factory`, `acceptance-coverage`.

   `code-review` is forked from Pocock's because its Spec axis must find a spec in any pack, through the manifest. The fork records its upstream commit, so a retro or a periodic diff can show upstream changes worth taking. _Not editing upstream copies in place_: an update would overwrite them.

3. **The Pocock planning skills become a workflow pack**: `to-spec`, `to-tickets`, `implement`, `implement-spec`, `triage`, `wayfinder`, `grill-with-docs`, `to-questionnaire`, `setup-matt-pocock-skills`. A pack never ships a skill with a factory skill's name.

### The manifest

4. **One machine-readable manifest**, `factory.yaml`, instead of prose in `docs/agents/`, so the doctor can validate it and every skill reads the same facts. It holds:
   - the factory version;
   - the pack;
   - the run contract (decision 5);
   - the workflow adapter (decision 6).

   `AGENTS.md` and the README point at it; prose in `docs/agents/` stays for what needs explaining, such as the issue tracker's conventions. _Not markdown files_: nothing could check them.

5. **The run contract**: one command per role.
   - **check**: everything a PR must pass, as CI runs it;
   - **serve** and **serve stop**: the app on a throwaway database, with its URL, login and ports;
   - **seed**: data in every state a screen can show (optional);
   - **test one**: a single test file or name;
   - **ui**: whether the repo has one, and at which widths it's reviewed.

   In a repo we own, these are `./check`, `./serve` and `./seed` from a stack template. In a client's repo they map onto what's there (`npm run verify`, `docker compose up`), and nothing is added to its root but the manifest.

6. **The workflow adapter**:

   | Key | Pocock pack | OpenSpec |
   |---|---|---|
   | `specs` (where the spec for a branch is) | `.scratch/<feature>/spec.md` | `openspec/changes/<change>/` |
   | `criteria` (a command printing a spec's acceptance-criterion IDs) | `A1`… under `## Acceptance` | `#### Scenario:` names |
   | `work` (where work items are, how work closes) | `issues/NN-*.md`, `Status: resolved` | `tasks.md`, then `openspec archive` |
   | `entry` (the commands that plan and build) | `/grill-with-docs`, `/to-spec`, `/to-tickets`, `/implement` | `/opsx:propose`, `/opsx:apply` |

   The pack supplies the `criteria` command, so no factory code parses a spec format. Each pack has an adapter template that `setup-factory` fills in.

### Everyone gets the same tools

7. **Skills are installed per repo, pinned, for every agent.**
   - The repo's `skills-lock.json` lists the factory skills at the manifest's version, plus the pack. The skills CLI restores them with `npx skills install`, for every agent a collaborator uses (Claude Code, opencode, Codex and others share the skills format).
   - The devcontainer's post-create step runs that restore, so opening the repo is enough.
   - _Not a personal global install_: a collaborator wouldn't have it, and versions would drift between people.
   - _Not only a Claude Code plugin_: it reaches Claude Code users only, and even then each user must install it, since a repo's `enabledPlugins` doesn't install anything.

8. **Personal skills must not shadow factory skills.** In Claude Code a personal skill beats a project skill of the same name, so a stale `~/.claude/skills/code-review` would silently replace the pinned one for that person. `factory doctor` warns locally when a personal skill shadows a factory skill. The factory skills leave the author's own `~/.agents/skills` on migration.

9. **The `factory` CLI is the same tool for people, agents and CI.**
   - Commands: `doctor`, `ship-check` (check and acceptance coverage), `init`, `upgrade`.
   - It's plain Node, run with `npx` from a tag of this repo, so it needs no install and is pinned like the skills.
   - The skills are conveniences on top of it: `/ship` calls `factory ship-check` before the reviews.
   - _Not logic inside skills_: a person without an agent, and CI, couldn't run it.

10. **Upgrades are PRs.** `factory upgrade` moves the manifest's version and the lock together. A scheduled workflow in each repo opens that PR when a new factory version is released. Releases follow semver, and a major version notes what a repo must change.

### Adherence

11. **The doctor checks conformance.** `factory doctor`:
    - validates the manifest against its schema;
    - checks that every contract command exists and runs (`check` and `criteria` are run, not just looked up);
    - checks that `skills-lock.json` matches the manifest's version and isn't edited by hand (the lock's hashes);
    - checks that `AGENTS.md` points at the manifest and `/ship`;
    - checks that CI uses the factory workflow;
    - checks that every spec the pack calls active has acceptance criteria.

    It prints one line per check, like `./check`, and a fix for each failure.

12. **CI enforces it, for every PR, from anyone.**
    - A reusable workflow in this repo runs `factory doctor`, `npx skills install --frozen-lockfile`, the contract's `check` and `acceptance-coverage`.
    - A repo calls it with one `uses:` line, pinned to the factory version.
    - The repo's ruleset requires that job on the default branch, so no PR merges around it, whether a person or an agent wrote it.
    - An Azure Pipelines template does the same for client repos on Azure DevOps.

13. **Agents get early warning.** A `SessionStart` hook in the repo's `.claude/settings.json` (shared with the repo) runs `factory doctor --quick` and says what's wrong before work starts. `/ship` refuses to open a PR while the doctor or `ship-check` fails, and says which check.

14. **Ship is the one gate to a PR**, whatever the pack:
    1. `factory ship-check`;
    2. `code-review`;
    3. `experience-review`, when the diff touches a UI;
    4. the PR body, from the repo's PR template, with both reviews' findings as evidence.

    A repo's `AGENTS.md` says "finish with `/ship`" instead of listing steps.

15. **Retro routes each finding to its layer**:
    - something only this repo needs goes into its standards, checks or scripts;
    - something about the method goes into the pack's adapter template;
    - something about how we work anywhere goes into this repo, as a PR.

16. **`setup-factory` (and `factory init`) prepares a repo**:
    - writes the manifest;
    - installs the pinned skills and the pack;
    - adds the CI workflow, the PR template, the SessionStart hook and the devcontainer restore step;
    - for a stack it has a template for, scaffolds `./check`, `./serve` and `./seed`;
    - proposes the ruleset.

    Issue-tracker templates: local markdown, GitHub, GitLab and Azure DevOps. The first stack template is .NET + React, from Chores.

## Acceptance

- A1. A collaborator who clones a factory repo and opens its devcontainer has the pinned factory skills and pack for their agent, without installing anything else.
- A2. `factory doctor` passes on a conforming repo and, on a repo missing any manifest key, command, lock entry or CI step, fails and names it with a fix.
- A3. A PR whose `check` fails, whose criteria lack tests, or whose lock differs from the manifest can't merge.
- A4. A personal skill with a factory skill's name makes the doctor warn locally.
- A5. `setup-factory` with the Pocock pack leaves a fresh repo where `/to-spec`, `/implement` and `/ship` work and the doctor passes.
- A6. The same with OpenSpec: `/opsx:propose`, `/opsx:apply` and `/ship` work, and `code-review`'s Spec axis quotes the change's Scenarios.
- A7. No factory skill or CLI command names `.scratch`, `openspec/`, `./check`, `./serve` or a port. It reads them from the manifest.
- A8. A new factory release reaches a repo as a PR that moves the manifest and the lock together.
- A9. A retro finding names the layer it belongs to.

## Slices

1. **Manifest and doctor**: the `factory.yaml` schema; `factory doctor` for the manifest, the commands and the lock; Chores' manifest written by hand.
2. **CI gate**: the reusable workflow and Chores' ruleset requiring it. From here, Chores can't drift.
3. **Pinned skills**: the factory skills and the Pocock pack installed per repo in Chores, restored by its devcontainer; the factory skills removed from `~/.agents/skills`; the shadowing check.
4. **Ship**: `factory ship-check`, `acceptance-coverage`, the `/ship` skill, the forked `code-review` reading the manifest, and the SessionStart hook. This absorbs the generic half of Chores' draft spec on acceptance tests (branch `worktree-acceptance-tests`).
5. **Setup and upgrades**: `setup-factory`/`factory init`, the .NET + React stack template, `factory upgrade` and the scheduled upgrade workflow.
6. **Second repo**: InnovationRadar on OpenSpec, set up with `factory init`, with a collaborator's clone as the test of A1.
7. **Retro routing.**

## For the grilling

- **Who are the collaborators?**
  - Your household (Chores) and 4Dotnet colleagues can be given access to a private personal repo.
  - Client teams on their own GitHub org or Azure DevOps can't call a reusable workflow or run `npx` from it.
  - Does the factory move to the 4Dotnet organisation, become public, or get vendored into client repos (a copy at a version, with the doctor checking it's unmodified)?
- Does the skills CLI install from a private repo over SSH and in CI (with a token), or does the lock need another source?
- Strict or lenient doctor on existing repos: fail on everything from day one, or a `factory.yaml` list of accepted exceptions that shrinks?
- Should managed settings ever be used (for a team with Claude Teams/Enterprise) to force the factory plugin, or is CI enforcement enough?
- Should `ship` also check the branch is up to date with main, or leave that to the ruleset?
- Fork `retro`, or wrap it with a factory skill that adds the routing?
