# software-factory

A reusable, agent-driven development process, in three parts ([ADR 0003](docs/adr/0003-backbone-factory-and-pack.md)):

- the **backbone** makes sure what's built is good, through checkpoints, reviews and CI, and that everyone has the same tools at the same version;
- the **factory** is the shared process from a ready spec to a merged PR: tickets, batches, implementing, opening the PR, and watching it until merged;
- the **pack** is how a project writes its specs, chosen per repo. v1 has the Pocock pack.

Findings from projects come back as issues on this repo; see [`CONTRIBUTING.md`](CONTRIBUTING.md).

Each project pins a release in one machine-readable **manifest**, `factory.yaml`. The `factory` CLI checks it, and CI enforces it.

Status: v1 in progress. The design is the spec, [`.scratch/layers/spec.md`](.scratch/layers/spec.md). Terms are defined in [`GLOSSARY.md`](GLOSSARY.md), and decisions with lasting trade-offs are in [`docs/adr/`](docs/adr/).

## The `factory` CLI

Plain Node (22 or later), run with `npx` from a tag of this repo, with nothing to install. While the repo is private, this needs read access to it.

```sh
npx -y --allow-git=root 'github:lordalisat/software-factory#v0.1.0' doctor
```

From npm 12, npm doesn't fetch packages from git unless told to, so `--allow-git=root` is needed. It allows only the factory itself to come from git, not its dependencies.

`factory doctor` checks a project's structure against the factory. It prints one line per conformance rule, with a fix for each failure, and exits non-zero when a rule fails. For now it checks that `factory.yaml` exists and matches the manifest's schema.

## The manifest

`factory.yaml` at a project's root holds the factory version, the pack and its binding, the run contract and the project's supported agents:

```yaml
factory: 0.1.0 # the factory version this project pins

pack: # the pack binding
  name: pocock
  specs: .scratch/<feature>/spec.md # where the spec for a branch is
  criteria: ./scripts/criteria # a command printing a spec's acceptance-criterion IDs
  work:
    items: .scratch/<feature>/issues/NN-*.md # where work items are
    done: "Status: resolved" # how a work item closes
  entry: [/grill-with-docs, /to-spec, /to-tickets, /implement] # the commands that plan and build

run: # the run contract: one command per role
  check: ./check # everything a PR must pass, as CI runs it
  serve: ./serve # the app on a throwaway database
  serve-stop: ./serve stop
  seed: ./seed # optional: data in every state a screen can show
  test-one: ./check --one # a single test file or name
  covered: ./covered # the acceptance-criterion IDs that have a test naming them
  ui: [390, 1280] # the widths the UI is reviewed at, or [] when there is no UI

agents: [claude-code, codex, opencode, pi]
```

The **pack binding** is how factory skills find a pack's specs, criteria and work items without parsing any spec format. The pack supplies `criteria`, and the stack supplies `covered`. Acceptance coverage is the set of IDs `criteria` prints that `covered` doesn't.

The **run contract** names one command per role, so no factory skill or command hard-codes `./check` or a port. In a repo we own, these are scripts from a stack template. In a client's repo, they map onto what's already there.

## Working on the factory

`./check` runs the lint (oxlint) and the tests (`node:test`). It's what CI runs on every PR.

```sh
npm ci
./check
```
