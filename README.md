# software-factory

A reusable, agent-driven development process. What's about how we work and improve is owned here and pinned by each project. How a project plans and builds is its **pack**, chosen per repo. Each project states both in one machine-readable **manifest**, `factory.yaml`, which the `factory` CLI checks and CI enforces.

Status: v1 in progress. The design is the spec, [`.scratch/layers/spec.md`](.scratch/layers/spec.md). Terms are defined in [`GLOSSARY.md`](GLOSSARY.md), and decisions with lasting trade-offs are in [`docs/adr/`](docs/adr/).

## The `factory` CLI

Plain Node (22 or later), run with `npx` from a tag of this repo, with nothing to install. While the repo is private, this needs read access to it.

```sh
npx -y --allow-git=root 'github:lordalisat/software-factory#v0.1.0' doctor
```

From npm 12, npm doesn't fetch packages from git unless told to, so `--allow-git=root` is needed. It allows only the factory itself to come from git, not its dependencies.

`factory doctor` checks a project's structure against the factory. It prints one line per conformance rule, with a fix for each failure, and exits non-zero when a rule fails. Its conformance rules so far:

- **manifest**: `factory.yaml` exists and is valid YAML.
- **manifest schema**: it matches the manifest's schema.
- **run contract**: every run contract command exists and is executable. It runs none of them, and never `check`.
- **acceptance criteria**: `pack.criteria` prints at least one ID for each spec `pack.active` lists.

## The manifest

`factory.yaml` at a project's root holds the factory version, the pack and its binding, the run contract and the project's supported agents:

```yaml
factory: 0.1.0 # the factory version this project pins

pack: # the pack binding
  name: pocock
  specs: .scratch/<feature>/spec.md # where the spec for a branch is
  active: ./scripts/active # a command printing the path of each active spec, one per line
  criteria: ./scripts/criteria # a command printing a spec's acceptance-criterion IDs, given its path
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

The **pack binding** is how factory skills find a pack's specs, criteria and work items without parsing any spec format. The pack supplies `active` and `criteria`, and the stack supplies `covered`. Acceptance coverage is the set of IDs `criteria` prints that `covered` doesn't.

The **run contract** names one command per role, so no factory skill or command hard-codes `./check` or a port. In a repo we own, these are scripts from a stack template. In a client's repo, they map onto what's already there.

## Working on the factory

`./check` runs the lint (oxlint) and the tests (`node:test`). It's what CI runs on every PR.

```sh
npm ci
./check
```
