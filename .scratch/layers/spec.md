# The factory's layers

Drafted 2026-11-25 and grilled the same day. Cut tickets from Slices. Terms are defined in [`GLOSSARY.md`](../../GLOSSARY.md); decisions with lasting trade-offs are in [`docs/adr/`](../../docs/adr/).

## Why

The agent-driven process built on Chores (12–24 Nov: 26 PRs in about 19 active hours) works, but it lives in one repo and on one machine. Its PR checklist sits in Chores' `AGENTS.md`, its run commands (`./check`, `./serve`, `./seed`) are Chores scripts the skills assume, its planning is tied to one method (the Pocock skills), and its skills are installed in one person's `~/.agents`. A collaborator who clones Chores gets none of the skills. Nothing stops them, or their agent, from skipping the process.

The factory makes the process portable and shared:

- what's about *how we work and improve* is owned here;
- *how a project plans and builds* is chosen per repo, as its pack;
- every project **declares and pins** the factory it uses, so everyone working on it, person or agent, gets the same tools at the same version;
- conformance is **checked by CI**, so the structure holds even for someone who never runs an agent.

## Scope

- **v1**: the factory is a private repo under a personal account. Its users are Chores and 4Dotnet colleagues, who get read access to it.
- **Later, client repos**: making the factory public, vendoring it, an Azure Pipelines template, and GitLab and Azure DevOps issue-tracker templates.

## Decisions

### Layers

1. **Three places, by who owns the change.**

   | Layer | Where | Contains |
   |---|---|---|
   | Factory | this repo, pinned per project | factory skills (overrides and the upstream pins), the `factory` CLI, the CI workflow template, stack and pack templates |
   | Pack | per project, at the version the factory's pack template pins | planning and implementation |
   | Project | the repo | `GLOSSARY.md`, `docs/adr/`, `CODING_STANDARDS.md`, specs, the manifest |

   Personal tooling (nono profiles, editor and shell setup, personal extra skills) stays in each person's dotfiles and is never required.

2. **Factory skills** ([ADR 0001](../../docs/adr/0001-upstream-skills-with-wrapping-overrides.md)):
   - Upstream skills, installed in each project from their own source at the commit the factory version lists: `grilling`, `grill-me`, `writing-for-agents`, `domain-modeling`, `research`, `prototype`, `diagnosing-bugs`, `codebase-design`, `improve-codebase-architecture`, `wait-what`, `teach`, `handoff`, `tdd`.
   - Overrides, which take an upstream skill's name and call it, while the upstream skill is installed as `upstream-<name>` (the skills CLI's `--rename`):
     - `code-review`: finds the branch's spec through the pack binding and gives it to the upstream skill's Spec axis;
     - `retro`: runs the upstream skill, then routes each finding to its layer (decision 15).
   - Owned here: `experience-review`, `ship`, `clean-up`, `setup-factory`, `acceptance-coverage`.

   `acceptance-coverage` is the agent's side of the gate's coverage rule. The CLI only computes which criterion IDs lack a test. The skill takes those IDs, writes the missing tests or tags existing ones with the stack's convention, and runs `factory gate` again. `ship` calls it when the gate reports missing coverage.

   A fork is the fallback only when an override can't express the change. A fork records its upstream commit.

3. **The Pocock planning skills become a pack**: `to-spec`, `to-tickets`, `implement`, `implement-spec`, `triage`, `wayfinder`, `grill-with-docs`, `to-questionnaire`, `setup-matt-pocock-skills`. A pack never ships a skill with a factory skill's name.

### The manifest

4. **One machine-readable manifest**, `factory.yaml`, instead of prose in `docs/agents/`, so the doctor can validate it and every skill reads the same facts. It holds:
   - the factory version;
   - the pack and its binding (decision 6);
   - the run contract (decision 5);
   - the project's supported agents (decision 17);
   - accepted exceptions (decision 11).

   `AGENTS.md` and the README point at it; prose in `docs/agents/` stays for what needs explaining, such as the issue tracker's conventions. _Not markdown files_: nothing could check them.

5. **The run contract**: one command per role.
   - **check**: everything a PR must pass, as CI runs it;
   - **serve** and **serve stop**: the app on a throwaway database, with its URL, login and ports;
   - **seed**: data in every state a screen can show (optional);
   - **test one**: a single test file or name;
   - **covered**: the acceptance-criterion IDs that have a test naming them;
   - **ui**: whether the repo has one, and at which widths it's reviewed.

   In a repo we own, these are `./check`, `./serve` and `./seed` from a stack template. In a client's repo (later) they map onto what's there (`npm run verify`, `docker compose up`), and nothing is added to its root but the manifest.

   The convention that ties a test to a criterion (for example `[A3]` in a .NET test name) belongs to the stack template, which supplies `covered`. No factory code parses tests.

6. **The pack binding**: the manifest's `pack` section.

   | Key | Pocock pack | OpenSpec |
   |---|---|---|
   | `specs` (where the spec for a branch is) | `.scratch/<feature>/spec.md` | `openspec/changes/<change>/` |
   | `active` (a command printing the path of each active spec) | specs with open work items | the changes `openspec list` shows, as `openspec/changes/<change>/` |
   | `criteria` (a command printing a spec's acceptance-criterion IDs) | `A1`… under `## Acceptance` | `#### Scenario:` names |
   | `work` (where work items are, how work closes) | `issues/NN-*.md`, `Status: resolved` | `tasks.md`, then `openspec archive` |
   | `entry` (the commands that plan and build) | `/grill-with-docs`, `/to-spec`, `/to-tickets`, `/implement` | `/opsx:propose`, `/opsx:apply` |

   The pack supplies `active` and `criteria`, so no factory code parses a spec format or knows where a pack keeps its specs. Acceptance coverage is the set difference between `criteria` and the run contract's `covered`. Each pack has a pack template that `setup-factory` fills in. The template also pins the pack's tested version: the Pocock skills' commits, or OpenSpec's npm version.

### Everyone gets the same tools

7. **Skills are installed per project, pinned, for every agent.**
   - The project's `skills-lock.json` holds exactly the entries the manifest's factory version lists: upstream skills (including the renamed `upstream-<name>` copies), the factory's own skills, and the pack at its pinned version. The lock records each skill's source, commit and content hash.
   - The skills CLI restores them with `npx skills install` (an alias of `experimental_install`; the CLI's version is pinned, since the command is still marked experimental). `--frozen-lockfile` is the default in CI.
   - The devcontainer's post-create step runs that restore, so opening the repo is enough.
   - _Not a personal global install_: a collaborator wouldn't have it, and versions would drift between people.
   - _Not only a Claude Code plugin_: it reaches Claude Code users only, and even then each user must install it, since a repo's `enabledPlugins` doesn't install anything.

8. **Personal skills must not shadow pinned skills.**
   - Agents settle a name clash differently. In Claude Code a personal skill beats a project one, silently. Pi keeps the first one it finds, with a warning. Codex doesn't merge them. So a stale personal `code-review` would replace the pinned override for that person.
   - The rule covers every name in the project's lock: factory skills, overrides, renamed upstream skills and pack skills.
   - `factory doctor` warns when a personal skills folder of any supported agent has one of those names: `~/.claude/skills`, `~/.agents/skills` (Codex, Pi, OpenCode), `~/.config/opencode/skills` and `~/.pi/agent/skills`.
   - `ship` refuses to run while a skill it uses is shadowed in the current agent's personal folders, and names the skill and the folder.
   - The factory skills leave the author's own personal folders on migration.

9. **The `factory` CLI is the same tool for people, agents and CI.**
   - Commands: `doctor`, `gate` (the check plus acceptance coverage), `review`, `init`, `upgrade`.
   - It's plain Node, run with `npx` from a tag of this repo, so it needs no install and is pinned like the skills. While the factory is private, that needs read access to this repo.
   - The skills are conveniences on top of it: the `ship` skill calls `factory gate` before the reviews.
   - _Not logic inside skills_: a person without an agent, and CI, couldn't run it.

10. **Upgrades are PRs.** `factory upgrade` moves the manifest's version, the lock entries and the copied workflow together. A scheduled workflow in each project opens that PR when a new factory version is released. An upstream bump in the factory is a factory release, so it reaches projects the same way. Releases follow semver, and a major version notes what a project must change.

### Adherence

11. **The doctor checks structure, by conformance rules.** `factory doctor`:
    - validates the manifest against its schema;
    - checks that every run contract command exists and is executable, and runs `criteria` (fast) to check that every spec the pack calls active has acceptance criteria;
    - checks that `skills-lock.json` holds exactly the entries the manifest's version lists, and that installed content matches the lock's hashes;
    - checks that the Claude Code mirror matches `.agents/skills/` (decision 17);
    - checks that `AGENTS.md` points at the manifest and the `ship` skill;
    - checks that the CI workflow matches the pinned version's template;
    - warns about shadowing (decision 8).

    It doesn't run `check`; `gate` and CI do. It prints one line per rule, like `./check`, and a fix for each failure.

    A project can list accepted exceptions in the manifest, each with a reason. The doctor fails if the list grows compared with the default branch, so it can only shrink.

12. **CI enforces it, for every PR, from anyone** ([ADR 0002](../../docs/adr/0002-ci-from-a-copied-workflow-template.md)).
    - `factory init` copies a workflow template into the project. It fetches the factory at the manifest's tag with a read-only token stored as a repo secret, then runs `factory doctor`, `npx skills install --frozen-lockfile` and `factory gate`.
    - _Not a reusable workflow_: GitHub shares a private repo's reusable workflow only with private repos of the same owner.
    - The project's ruleset requires that job on the default branch, and requires branches to be up to date, so no PR merges around it, whether a person or an agent wrote it.

13. **Agents get early warning where they can.**
    - `ship` refuses to open a PR while the doctor or `gate` fails, or a skill it uses is shadowed, and says why. That works in every agent.
    - Where an agent has session hooks, its adapter also runs `factory doctor` at the start of a session: a `SessionStart` hook in Claude Code's shared `.claude/settings.json`, a `SessionStart` hook in `.codex/hooks.json`, a plugin in OpenCode, an extension in Pi. Codex hooks and Pi extensions run only once each person trusts them.
    - None of this is enforcement; CI is (decision 12). Managed settings aren't used; revisit only if a client team on Claude Enterprise needs it.

14. **Ship is the one gate to a PR**, whatever the pack:
    1. `factory gate`;
    2. `code-review`;
    3. `experience-review`, when the diff touches a UI;
    4. the PR body, from the repo's PR template, with both reviews' findings as evidence.

    It doesn't rebase or check that the branch is up to date with main; the ruleset does. A project's `AGENTS.md` says "finish with the `ship` skill" instead of listing steps.

15. **Retro routes each finding to its layer**:
    - something only this project needs goes into its standards, checks or scripts;
    - something about the method goes into the pack template;
    - something about how we work anywhere goes into this repo, as a PR.

16. **`setup-factory` (and `factory init`) prepares a project**:
    - writes the manifest;
    - installs the pinned skills and the pack;
    - creates `.claude/` before installing when Claude Code is listed, since the skills CLI only mirrors into an existing agent folder;
    - adds the CI workflow, the PR template, each agent's session hook and the devcontainer restore step;
    - for a stack it has a template for, scaffolds `./check`, `./serve`, `./seed` and `covered`;
    - proposes the ruleset and the token secret.

    Issue-tracker templates in v1: local markdown and GitHub. The first stack template is .NET + React, from Chores.

### Any agent

17. **An agent-neutral core, plus thin adapters.**
    - The core works the same in every supported agent:
      - the manifest, the `factory` CLI and CI;
      - `AGENTS.md`, which Codex, OpenCode and Pi read natively;
      - skills in the Agent Skills format (`SKILL.md`) in the project's `.agents/skills/`, the project folder Codex, OpenCode and Pi read.
    - The manifest lists the project's agents. `factory init` and `factory upgrade` write an agent adapter for each:
      - Claude Code doesn't read `.agents/skills/`, so it gets the skills mirrored into `.claude/skills/` by the skills CLI (links; on Windows, junctions or copies when links fail), a `CLAUDE.md` of one line (`@AGENTS.md`), and the session hook. Claude Code reads `AGENTS.md` natively only when no `CLAUDE.md` or `CLAUDE.local.md` exists, so the one-line `CLAUDE.md` stays;
      - the others get only their session hook.
    - _Not Claude Code first with ports later_: the four would drift apart.

18. **Owned skills are written for any agent.**
    - An owned factory skill names capabilities, never one agent's tools: "ask the user" (not `AskUserQuestion`), "in a fresh context" (not the `Agent` tool), "run the `code-review` skill" (not `/code-review` or the `Skill` tool).
    - A capability some agents lack gets a fallback in the same sentence. For example, `code-review`'s two axes run as parallel sub-agents where the agent has them, otherwise through `factory review`.
    - The factory's own `check` includes a skill lint that fails an owned skill on one agent's tool names, environment variables (`$CLAUDE_*`) or folders (`.claude/`) outside the adapters. On upstream skills it only warns: the factory can't edit them, and the release trial (decision 20) is the real test. An upstream skill that actually breaks in a supported agent gets an override, and an upstream PR is offered either way.

19. **Reviews can run outside the agent.** `factory review <axis>` runs one review in a fresh headless session (`claude -p`, `codex exec`, `opencode run`, `pi -p`).
    - Locally it uses the person's own agent, from the command line or their config.
    - In CI it uses the agent the manifest names, so results are comparable and the API cost sits on one key. CI runs a review only when the project provides that key.
    - A CI review is advisory: it posts its findings as a PR comment and never blocks a merge. The required job (decision 12) needs no agent: the doctor, the frozen restore and the gate are plain commands.
    - This gives every agent the same fresh-context reviews, including Pi, which has no sub-agents built in. `ship` uses it where the agent can't start sub-agents.

20. **Every release is tried in every supported agent.** Before a factory release, one small change goes from `ship` to a PR in a scratch repo with each supported agent and each pack. The release notes record the result per agent. A supported agent that fails blocks the release, or leaves the supported list with a note. An agent joins the list when someone who uses it offers to run its trial; Cursor and GitHub Copilot are candidates after v1.

## Acceptance

- A1. A collaborator with read access to the factory, who clones a factory project and opens its devcontainer, has the pinned factory skills and pack for their agent, without installing anything else.
- A2. `factory doctor` passes on a conforming project and, on a project missing any manifest key, command, lock entry or CI step, fails and names it with a fix.
- A3. A PR whose `check` fails, whose criteria lack tests, or whose lock differs from the manifest's version can't merge.
- A4. A personal skill with the name of any skill in the project's lock, in any supported agent's personal folder, makes the doctor warn, and makes `ship` refuse when `ship` uses that skill.
- A5. `setup-factory` with the Pocock pack leaves a fresh project where `/to-spec`, `/implement` and `ship` work and the doctor passes.
- A6. The same with OpenSpec: `/opsx:propose`, `/opsx:apply` and `ship` work, and `code-review`'s Spec axis quotes the change's Scenarios.
- A7. No owned factory skill or CLI command names `.scratch`, `openspec/`, `./check`, `./serve` or a port. It reads them from the manifest.
- A8. A new factory release, including one that only bumps an upstream pin, reaches a project as a PR that moves the manifest, the lock and the CI workflow together.
- A9. A retro finding names the layer it belongs to.
- A10. With each of Claude Code, Codex, OpenCode and Pi, a collaborator can run the pack's plan and build commands and `ship` on a factory project, and the doctor passes.
- A11. An owned factory skill naming an agent-specific tool, environment variable or folder outside an adapter fails the factory's own `check`; an upstream skill doing so makes it warn.
- A12. `code-review` gives both axes a fresh context in an agent without sub-agents, through `factory review`.
- A13. Running `code-review` invokes the override, which calls `upstream-code-review`, in every supported agent.
- A14. Adding an accepted exception to the manifest fails the doctor; removing one passes.

## Slices

1. **Manifest and doctor**: the `factory.yaml` schema; `factory doctor` for the manifest, the commands, the lock and accepted exceptions; Chores' manifest written by hand.
2. **CI gate**: the workflow template that fetches the factory with a token, copied into Chores, and Chores' ruleset requiring it. From here, Chores can't drift.
3. **Pinned skills, any agent**: the upstream pins and the Pocock pack installed per project in Chores under `.agents/skills/`, mirrored for Claude Code, restored by its devcontainer; the factory skills removed from the author's personal folders; the shadowing rule over the whole lock; the skill lint (failing owned skills, warning on upstream).
4. **Ship**: `factory gate`, `covered` in Chores, `acceptance-coverage`, the `ship` skill (refusing while shadowed), the `code-review` override reading the pack binding, `factory review`, and the session hook for each agent. This absorbs the generic half of Chores' draft spec on acceptance tests (branch `worktree-acceptance-tests`).
5. **Setup and upgrades**: `setup-factory`/`factory init`, the .NET + React stack template, the pack templates with their pinned versions, `factory upgrade` and the scheduled upgrade workflow.
6. **Second project**: InnovationRadar on OpenSpec, set up with `factory init`, with a collaborator's clone as the test of A1.
7. **Retro routing**: the `retro` override.
8. **Agent matrix**: the release trial of decision 20, scripted as far as the agents allow, and run for the first release.
