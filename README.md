# software-factory

A shared, agent-driven way to go from a spec to a merged PR, that any repo can pin.

You write a spec. An agent (Claude Code, Codex, OpenCode or Pi) builds it in small batches, each one reviewed before its PR opens and watched until it merges. Everyone gets the same skills at the same version, and CI checks every PR against the pinned release, even for someone who never runs an agent.

It has three parts ([ADR 0003](docs/adr/0003-backbone-factory-and-pack.md)):

- **the backbone** makes sure what's built is good: the reviews, the doctor and CI;
- **the factory** is the process from a ready spec to a merged PR;
- **the pack** is how a project writes its specs, chosen per repo. v1 has the Pocock pack.

A project pins a release in one file, `factory.yaml`.

## The loop

```mermaid
flowchart TD
    spec["Spec and tickets<br/>/to-spec, /to-tickets"] --> ready{"spec-review:<br/>ready?"}
    ready -- not yet --> spec
    ready -- yes --> batch["build: agree the next batch"]
    batch --> implement

    subgraph loop ["implement-and-review: until the checkpoint is clean"]
        implement["Implement, test-first<br/>(the pack's implement role)"] --> checkpoint["Before-PR checkpoint<br/>check · code-review · security-review<br/>· experience-review for a UI"]
        checkpoint -- findings --> implement
    end

    checkpoint -- "clean: a new batch" --> openpr["open-pr<br/>closes the batch's tickets,<br/>evidence from the checkpoint"]
    openpr --> babysit["babysit<br/>failing checks, branch behind,<br/>review comments"]
    checkpoint -- "clean: a PR's fix" --> babysit
    babysit -- "a fix to make" --> implement
    babysit -- "design, spec or scope" --> you(["Asks you"])
    babysit --> merged(["Merged, then the next batch<br/>CI requires the doctor and check"])
    merged -. retro .-> findings["Findings to the project,<br/>or as issues on this repo"]
```

The heart of it is the loop in the middle, the `implement-and-review` skill: implement, then review, until the before-PR checkpoint is clean. `build` agrees the batch, checks the spec and hands the batch to it, then to `open-pr`. A batch's tickets close with its PR: `open-pr` runs the pack's close role, so markdown tickets are marked resolved on the branch, GitHub issues by `Closes #N` in the PR. `babysit` watches the PR until it merges, sending each fix back through `implement-and-review`.

You can run the loop two ways:

- **With your agent**, interactively: ask it to `build` the spec's next batch. It asks before anything you'd want a say in.
- **Unattended**: `factory run <spec>` plans the batches, asks you to approve the plan once, then builds them in containers, two at a time. A batch that needs you stops with a question, answered with `factory answer`; the others go on. Claude Code only.

## Getting started

You need Node 22 or later, `gh` signed in, and one of the agents. Each release is a tag of this repo; the commands below use `v0.2.0-rc.3`, so put in the newest (`git ls-remote --tags https://github.com/lordalisat/software-factory`).

**A new repo, with your agent:**

1. Add the `setup-factory` skill to the repo, at the release you want:

   ```sh
   TMPDIR=$PWD/.factory/tmp npx skills@1.9.0 add lordalisat/software-factory@v0.2.0-rc.3 --full-depth --skill setup-factory
   ```

   `TMPDIR` keeps the skills CLI's clone inside the repo, so the step works in a sandbox that blocks the system temp folder; init gitignores `.factory/` in step 2. It asks which agents to add it for. Add it to the repo, not with `-g`: the doctor warns about a personal copy of a skill the project pins. The CLI's panel may label `setup-factory` "Snyk: High Risk": likely because the skill runs shell commands (`factory init`, the doctor) and `gh api` calls that set the ruleset and the upgrade secret, each only after you say yes.
2. On a branch, ask your agent to set up the factory. The skill asks the questions init would (the release, your agents, where the pack keeps its issues), runs `factory init` with your answers, and fits the run contract to the project with you, writing `./check` and the other scripts where the project has none. It proposes the ruleset and the secret for the scheduled upgrade PR, applies them only when you say yes, and leaves the doctor passing.
3. Commit, push and open a PR.
4. Write a spec with `/to-spec`, then ask your agent to `build` it.

**A new repo, by hand:** the `factory` CLI runs from the release's tag, with nothing to install:

```sh
factory() { npx -y --allow-git=root 'github:lordalisat/software-factory#v0.2.0-rc.3' "$@"; }
```

1. Add the scripts the factory runs, at the repo's root: `./check`, which runs everything a PR must pass; `./serve` and `./serve stop` when the project is an app or service; `./seed` when it has screens to seed. A .NET + React repo gets these from init, with `./dev`, through which they run themselves in the devcontainer when run on the host.
2. On a branch, run init:

   ```sh
   factory init
   ```

   It asks which agents you use (ticking those it finds installed) and where the pack keeps its issues (`markdown` files in the repo, or `github` issues) and whether its domain docs are `single`- or `multi`-context, shows your choices with the command that makes them without asking, and goes on when you say so. To script it, pass the choices as flags, and it asks nothing: `factory init --agents claude-code -- --tracker markdown`. It ends with the doctor. Fix what it names and run init again until it passes, then check the `run` section of `factory.yaml`.
3. Commit, push and open a PR. Once its `factory` check has passed, run the two commands init printed: the ruleset that requires that check, and the secret for the scheduled upgrade PR.
4. Write a spec with `/to-spec`, then ask your agent to `build` it.

**An existing project:** follow [`docs/adopting.md`](docs/adopting.md).

## The tools

**The `factory` CLI**

| Command | What it does |
|---|---|
| `init` | Sets a repo up: the manifest, the skills, the CI workflows, each agent's session hook. |
| `doctor` | Checks the repo against its pinned release, one line per rule, each failure with its fix. Runs at session start and in CI. |
| `readiness` | Lists what the project lacks for agents to build well, such as a linter, end-to-end tests or coverage, most limiting first. |
| `upgrade` | Moves the repo to a newer release. A scheduled workflow opens it as a PR. |
| `run` · `answer` | Builds batches unattended in containers, and answers a blocked batch's question. |
| `retro` | Retros a run from its transcripts and files what it finds. |
| `clean-up` | Sweeps after a merge: removes merged worktrees and branches, stopping what each served, and fast-forwards the default branch. `--session` stops what this checkout served; `-n` prints the plan. |
| `review` | Runs one review in a fresh agent session: for CI, and for agents without sub-agents. |
| `before-pr` · `roles` · `find-shadowed` | Plumbing the skills use: checkpoint results, the pack's roles, shadowed skills. |

**Skills**, installed into each repo at the pinned release:

| Part | Skills |
|---|---|
| Factory | `build`, `implement-and-review`, `open-pr`, `babysit` |
| Backbone | `spec-review`, `code-review`, `security-review`, `experience-review`, `clean-up`, `retro`, `setup-factory`; pinned: `tdd`, `grilling`, `domain-modeling`, `codebase-design`, `writing-for-agents` |
| Pocock pack | `batch`, `implement`, `close-batch`; pinned: `to-spec`, `to-tickets`, `triage`, `wayfinder`, `research`, `prototype`, `grill-with-docs`, `to-questionnaire` |

Some pinned skills are yours to run, not an agent's: `to-spec`, `to-tickets`, `grill-with-docs`, `triage`, `wayfinder` and `to-questionnaire` can only be started by a person (type `/to-spec`), and an agent won't run them for you. No role of the factory uses one.

## Learn more

- [`docs/reference.md`](docs/reference.md): every command, doctor rule, skill and workflow in detail, and the manifest.
- [`docs/adopting.md`](docs/adopting.md): adopting the factory in an existing project.
- [`GLOSSARY.md`](GLOSSARY.md): the terms. [`docs/adr/`](docs/adr/): decisions with lasting trade-offs.
- [`.scratch/layers/spec.md`](.scratch/layers/spec.md): the design. Status: v1 in progress; the newest release is a candidate.
- [`CONTRIBUTING.md`](CONTRIBUTING.md): findings from projects come back as issues here. [`RELEASING.md`](RELEASING.md): how a release is made.

## Working on this repo

```sh
npm ci
./check
```

`./check` runs the lint, the skill lint, the tests, then the doctor and the check on `example/`, a small project the factory is built and tested against. It's what CI runs on every PR. This repo is itself a factory project, so `build` and `open-pr` work here too.
