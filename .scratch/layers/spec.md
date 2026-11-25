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
- **Supported agent**: a coding agent the factory is tested with: Claude Code, Codex, OpenCode and Pi to start.
- **Agent adapter**: the few files one agent needs beyond the agent-neutral core, such as Claude Code's `CLAUDE.md`.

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
   - The repo's `skills-lock.json` lists the factory skills at the manifest's version, plus the pack. The skills CLI restores them with `npx skills install`, for every agent a collaborator uses (see decision 17).
   - The devcontainer's post-create step runs that restore, so opening the repo is enough.
   - _Not a personal global install_: a collaborator wouldn't have it, and versions would drift between people.
   - _Not only a Claude Code plugin_: it reaches Claude Code users only, and even then each user must install it, since a repo's `enabledPlugins` doesn't install anything.

8. **Personal skills must not shadow factory skills.**
   - Agents resolve a name clash differently; in Claude Code a personal skill beats a project one, so a stale `~/.claude/skills/code-review` would silently replace the pinned one for that person.
   - `factory doctor` warns locally when any supported agent's personal skills folder has a factory skill's name: `~/.claude/skills`, `~/.agents/skills` (Codex, Pi) and `~/.config/opencode/skills`.
   - The factory skills leave the author's own `~/.agents/skills` on migration.

9. **The `factory` CLI is the same tool for people, agents and CI.**
   - Commands: `doctor`, `ship-check` (check and acceptance coverage), `init`, `upgrade`.
   - It's plain Node, run with `npx` from a tag of this repo, so it needs no install and is pinned like the skills.
   - The skills are conveniences on top of it: the `ship` skill calls `factory ship-check` before the reviews.
   - _Not logic inside skills_: a person without an agent, and CI, couldn't run it.

10. **Upgrades are PRs.** `factory upgrade` moves the manifest's version and the lock together. A scheduled workflow in each repo opens that PR when a new factory version is released. Releases follow semver, and a major version notes what a repo must change.

### Adherence

11. **The doctor checks conformance.** `factory doctor`:
    - validates the manifest against its schema;
    - checks that every contract command exists and runs (`check` and `criteria` are run, not just looked up);
    - checks that `skills-lock.json` matches the manifest's version and isn't edited by hand (the lock's hashes);
    - checks that `AGENTS.md` points at the manifest and the `ship` skill;
    - checks that CI uses the factory workflow;
    - checks that every spec the pack calls active has acceptance criteria.

    It prints one line per check, like `./check`, and a fix for each failure.

12. **CI enforces it, for every PR, from anyone.**
    - A reusable workflow in this repo runs `factory doctor`, `npx skills install --frozen-lockfile`, the contract's `check` and `acceptance-coverage`.
    - A repo calls it with one `uses:` line, pinned to the factory version.
    - The repo's ruleset requires that job on the default branch, so no PR merges around it, whether a person or an agent wrote it.
    - An Azure Pipelines template does the same for client repos on Azure DevOps.

13. **Agents get early warning where they can.**
    - `ship` refuses to open a PR while the doctor or `ship-check` fails, and says which check. That works in every agent.
    - Where an agent has session hooks, its adapter also runs `factory doctor --quick` at the start of a session: a `SessionStart` hook in Claude Code's shared `.claude/settings.json`, a plugin in OpenCode, an extension in Pi.
    - None of this is enforcement; CI is (decision 12).

14. **Ship is the one gate to a PR**, whatever the pack:
    1. `factory ship-check`;
    2. `code-review`;
    3. `experience-review`, when the diff touches a UI;
    4. the PR body, from the repo's PR template, with both reviews' findings as evidence.

    A repo's `AGENTS.md` says "finish with the `ship` skill" instead of listing steps.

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

### Any agent

17. **An agent-neutral core, plus thin adapters.**
    - The core works the same in every supported agent:
      - the manifest, the `factory` CLI and CI;
      - `AGENTS.md`, which Codex, OpenCode and Pi read natively;
      - skills in the Agent Skills format (`SKILL.md`) in the repo's `.agents/skills/`, the project folder Codex, OpenCode and Pi read.
    - The manifest lists the repo's `agents`. `factory init` and `factory upgrade` write an adapter for each:
      - Claude Code gets the skills mirrored into `.claude/skills/` by the skills CLI, a `CLAUDE.md` of one line (`@AGENTS.md`), and the session hook;
      - the others get only their session hook, where they have one.
    - The doctor checks that the mirror matches `.agents/skills/`.
    - _Not Claude Code first with ports later_: the four would drift apart.

18. **Skills are written for any agent.**
    - A factory skill names capabilities, never one agent's tools: "ask the user" (not `AskUserQuestion`), "in a fresh context" (not the `Agent` tool), "run the `code-review` skill" (not `/code-review` or the `Skill` tool).
    - A capability some agents lack gets a fallback in the same sentence. For example, `code-review`'s two axes run as parallel sub-agents where the agent has them, otherwise one after the other, each starting from only the diff and its brief.
    - The factory's own `check` includes a skill lint that fails on one agent's tool names, environment variables (`$CLAUDE_*`) or folders (`.claude/`) outside the adapters.

19. **Reviews can run outside the agent.** `factory review <axis>` runs one review in a fresh headless session of the agent named on its command line or in the user's config (`claude -p`, `codex exec`, `opencode run`, `pi -p`).
    - This gives every agent the same fresh-context reviews, including Pi, which has no sub-agents built in.
    - CI can run a review on a PR when the repo provides an API key.
    - `ship` uses it where the agent can't start sub-agents.

20. **Every release is tried in every supported agent.** Before a factory release, one small change goes from `ship` to a PR in a scratch repo with each supported agent. The release notes record the result per agent. A supported agent that fails blocks the release, or leaves the supported list with a note.

## Acceptance

- A1. A collaborator who clones a factory repo and opens its devcontainer has the pinned factory skills and pack for their agent, without installing anything else.
- A2. `factory doctor` passes on a conforming repo and, on a repo missing any manifest key, command, lock entry or CI step, fails and names it with a fix.
- A3. A PR whose `check` fails, whose criteria lack tests, or whose lock differs from the manifest can't merge.
- A4. A personal skill with a factory skill's name makes the doctor warn locally.
- A5. `setup-factory` with the Pocock pack leaves a fresh repo where `/to-spec`, `/implement` and `ship` work and the doctor passes.
- A6. The same with OpenSpec: `/opsx:propose`, `/opsx:apply` and `ship` work, and `code-review`'s Spec axis quotes the change's Scenarios.
- A7. No factory skill or CLI command names `.scratch`, `openspec/`, `./check`, `./serve` or a port. It reads them from the manifest.
- A8. A new factory release reaches a repo as a PR that moves the manifest and the lock together.
- A9. A retro finding names the layer it belongs to.
- A10. With each of Claude Code, Codex, OpenCode and Pi, a collaborator can run the pack's plan and build commands and `ship` on a factory repo, and the doctor passes.
- A11. A factory skill naming an agent-specific tool, environment variable or folder outside an adapter fails the factory's own `check`.
- A12. `code-review` gives both axes a fresh context in an agent without sub-agents, through `factory review`.
- A13. A personal skill shadowing a factory skill in any supported agent's personal folder makes the doctor warn.

## Slices

1. **Manifest and doctor**: the `factory.yaml` schema; `factory doctor` for the manifest, the commands and the lock; Chores' manifest written by hand.
2. **CI gate**: the reusable workflow and Chores' ruleset requiring it. From here, Chores can't drift.
3. **Pinned skills, any agent**: the factory skills and the Pocock pack installed per repo in Chores under `.agents/skills/`, mirrored for Claude Code, restored by its devcontainer; the factory skills removed from `~/.agents/skills`; the shadowing check; the skill lint, with the existing skills rewritten to pass it.
4. **Ship**: `factory ship-check`, `acceptance-coverage`, the `ship` skill, the forked `code-review` reading the manifest, `factory review`, and the session hook for each agent. This absorbs the generic half of Chores' draft spec on acceptance tests (branch `worktree-acceptance-tests`).
5. **Setup and upgrades**: `setup-factory`/`factory init`, the .NET + React stack template, `factory upgrade` and the scheduled upgrade workflow.
6. **Second repo**: InnovationRadar on OpenSpec, set up with `factory init`, with a collaborator's clone as the test of A1.
7. **Retro routing.**
8. **Agent matrix**: the release trial of decision 20, scripted as far as the agents allow, and run for the first release.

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
- The Claude Code mirror is a symlink by default. Is that fine for collaborators on Windows (a .NET consultancy has them), or should it be copies (`--copy`) that the doctor keeps in sync?
- Does `factory review` run the reviews on the user's own agent, or on one agent the repo chooses so results are comparable between collaborators?
- Which other agents are worth listing as supported later (Cursor and GitHub Copilot read skills too), and who tests them?
