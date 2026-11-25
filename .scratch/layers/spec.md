# The factory's layers

Drafted 2026-11-25; not grilled yet. Every decision is a proposal, with the alternative it beats. Grill it, then cut tickets from Slices.

## Why

The agent-driven process built on Chores (12–24 Nov: 26 PRs in about 19 active hours) works, but it lives in one repo. Its PR checklist sits in Chores' `AGENTS.md`, its run commands (`./check`, `./serve`, `./seed`) are Chores scripts that the skills assume, its clean-up skill knows Chores' devcontainer, and its planning is tied to one method (the Pocock skills). Using it on another repo, or on a client's repo that can't be reshaped, means copying and editing by hand.

The factory makes the process portable: what's about *how we work and improve* is global and owned here; what's about *how a project plans and builds* is chosen per repo; and a repo tells the global skills what they need through two small files.

## Terms

- **Factory**: this repo; the global skills and templates.
- **Workflow pack**: the planning and implementation method a repo uses, installed in that repo: the Pocock planning skills, OpenSpec, or another.
- **Run contract**: `docs/agents/commands.md` in a repo: how to check, serve, seed and test it.
- **Workflow adapter**: `docs/agents/workflow.md` in a repo: where its specs, acceptance criteria and work items are, and which commands plan and build.
- **Ship**: the one gate from finished work to a PR.

## Decisions

1. **Three places, by who owns the change.**

   | Layer | Where | Contains |
   |---|---|---|
   | Factory (global) | this repo, installed into `~/.agents/skills` | thinking and improvement skills, review skills, `ship`, `clean-up`, `setup-factory`, stack templates |
   | Workflow pack (per repo) | the repo's `.claude/skills/` + `skills-lock.json`, or the method's own install (`openspec init`) | planning and implementation |
   | Project (per repo) | the repo | `GLOSSARY.md`, `docs/adr/`, `CODING_STANDARDS.md`, specs, the run contract and workflow adapter |

   The environment (nono profiles, devcontainer conventions, agent-browser) stays in the dotfiles.

2. **Global skills**:
   - Taken from upstream unchanged, through the skills lock: `grilling`, `grill-me`, `retro`, `writing-for-agents`, `domain-modeling`, `research`, `prototype`, `diagnosing-bugs`, `codebase-design`, `improve-codebase-architecture`, `wait-what`, `teach`, `handoff`, `tdd`.
   - Owned here: `code-review`, `experience-review`, `ship`, `clean-up`, `setup-factory`, `acceptance-coverage`.

   `code-review` is forked from Pocock's because its Spec axis must find a spec in any workflow pack, through the adapter. The fork records its upstream commit, so `retro` or a periodic diff can show upstream changes worth taking. _Not editing the upstream copies in place_: an update would overwrite them.

3. **The Pocock planning skills become a workflow pack**: `to-spec`, `to-tickets`, `implement`, `implement-spec`, `triage`, `wayfinder`, `grill-with-docs`, `to-questionnaire`, `setup-matt-pocock-skills`. They're installed per repo and leave the global folder. A pack never installs a skill with a global skill's name, such as its own `code-review`.

4. **The run contract**, `docs/agents/commands.md`, names one command per role:
   - **check**: everything a PR must pass, as CI runs it;
   - **serve** and **serve stop**: the app on a throwaway database, and the URL, login and ports it uses;
   - **seed**: data in every state a screen can show (optional);
   - **test one**: a single test file or name;
   - **UI**: whether the repo has one, and at which widths it's reviewed.

   In a repo we own, the commands are `./check`, `./serve` and `./seed`, from a stack template. In a client's repo, the file maps the roles onto what's there (`npm run verify`, `docker compose up`), and nothing is added to its root. _Not requiring our scripts everywhere_: client repos often can't take them.

5. **The workflow adapter**, `docs/agents/workflow.md`, answers what the global skills ask:

   | Question | Pocock pack | OpenSpec |
   |---|---|---|
   | Where is the spec for this branch? | `.scratch/<feature>/spec.md` | `openspec/changes/<change>/` (proposal and spec deltas) |
   | What are its acceptance criteria and their IDs? | `## Acceptance`, `A1`… | `#### Scenario:` under a `### Requirement:` |
   | Where are the work items, and how is work closed? | `issues/NN-*.md`, `Status: resolved` | `tasks.md` checkboxes, then `openspec archive` |
   | Which commands plan and build? | `/grill-with-docs`, `/to-spec`, `/to-tickets`, `/implement` | `/opsx:propose`, `/opsx:apply` |
   | **criteria** command | prints the IDs of a spec's criteria | same |

   The pack, not the factory, supplies the `criteria` command, so no global skill parses a spec format. Each pack ships an adapter template; `setup-factory` writes the one a repo picked.

6. **Ship is the one gate to a PR**, whatever the pack. It runs, in order:
   1. the contract's **check**;
   2. `acceptance-coverage`: every ID from **criteria** appears in a test title, except criteria marked `(review)`;
   3. `code-review`;
   4. `experience-review`, when the diff touches a UI;
   5. the PR body, with both reviews' findings as evidence.

   A repo's `AGENTS.md` says "finish with `/ship`" instead of listing steps. A pack's implement command hands over to it. _Not a checklist in every `AGENTS.md`_: it drifts per repo and is skipped silently.

7. **Retro routes each finding to its layer**:
   - something only this repo needs goes into its standards, checks or scripts;
   - something about the method goes into the pack's adapter template, or a note on the fork;
   - something about how we work anywhere goes into this repo.

   This makes `retro` the factory's own feedback loop.

8. **`setup-factory` prepares a repo**:
   - asks for the workflow pack and installs it;
   - writes the run contract and the adapter;
   - for a stack it has a template for, scaffolds `./check`, `./serve`, `./seed`, a CI workflow that runs **check**, and a `CODING_STANDARDS.md` skeleton;
   - leaves `AGENTS.md` as pointers only.

   It reuses `setup-matt-pocock-skills` for the issue tracker when that pack is picked. Issue-tracker templates: local markdown, GitHub, GitLab and **Azure DevOps**. The first stack template is .NET + React, from Chores.

9. **Distribution**: the skills CLI installs this repo's skills into `~/.agents/skills` as copies, like any upstream skill, so sandboxed agents can't change them (the dotfiles keep `~/.agents/skills` read-only and symlink it into `~/.claude/skills`). Changes to the factory go through this repo's PRs. _Not a symlink to a working copy_: that would make the global skills writable from every sandbox. _Not a Claude Code plugin yet_: nothing needs a hook so far, and plain skills also work in opencode.

## Acceptance

- A1. In a fresh repo, `setup-factory` with the Pocock pack leaves a repo where `/to-spec`, `/implement` and `/ship` work without further edits.
- A2. The same with OpenSpec: `/opsx:propose`, `/opsx:apply` and `/ship` work, and `code-review`'s Spec axis quotes the change's Scenarios.
- A3. No global skill names `.scratch`, `openspec/`, `./check`, `./serve` or a port. It reads them from the run contract or the adapter.
- A4. `~/.agents/skills` holds no planning-pack skill after migration, and Chores still works with the pack installed in its repo.
- A5. `ship` refuses to open a PR when **check** fails or a criterion has no test, and says which.
- A6. A retro finding names the layer it belongs to.
- A7. The skills install with the skills CLI from this private repo onto a fresh machine.

## Slices

1. **Contract and adapter**: the formats of `commands.md` and `workflow.md`, written for Chores first (Pocock pack). `code-review` forked and reading the adapter, `experience-review` reading the contract, `clean-up` made generic (merged worktrees and branches, then **serve stop**).
2. **Ship**: the gate, with `acceptance-coverage`; Chores' `AGENTS.md` checklist replaced by it. This absorbs the generic half of Chores' draft spec on acceptance tests (branch `worktree-acceptance-tests`); the Playwright half stays a Chores feature.
3. **Packs move out**: the Pocock planning skills uninstalled globally and installed in Chores; adapter templates for the Pocock pack and OpenSpec.
4. **Setup**: `setup-factory`, the .NET + React stack template, and the Azure DevOps issue-tracker template.
5. **Second repo**: InnovationRadar (Next.js, Azure) on OpenSpec, set up with `setup-factory`. Proves A2, and is the demo.
6. **Retro routing**: `retro` wrapped (or forked) to name a layer per finding.

## For the grilling

- Does the skills CLI install from a private GitHub repo over SSH, or does distribution need another route?
- Fork `retro`, or wrap it with a factory skill that adds the routing?
- Should `ship` also merge-check (branch up to date with main), or leave that to GitHub?
- Is `test one` worth a contract role, or is it something an agent finds in the repo's README?
- One template per stack, or a template per concern (CI, serve, seed) that combines?
- Should opencode be tested as a second agent from the start, or only kept possible?
