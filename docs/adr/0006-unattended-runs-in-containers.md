# Unattended runs build batches in containers, with run state the factory owns

ADR 0005 kept `build` interactive in v1: when a pack's implement stops to ask, `build` asks the person, and unattended building was later. But most of the factory's time goes to work the person only watches: implementing, the review-fix cycles, babysitting CI. So v1 ends with **`factory run`**: the person approves a list of batches once, and each batch then runs `build` headless, in its own container, a few at a time. A batch that needs the person stops and waits, and the others go on. Merging each PR stays the person's.

- **The sandbox is the project's devcontainer**, under podman or docker. Each project already has one, which restores the pinned skills (decision 11), so a run gets the toolchain CI and collaborators have, on any OS. nono stays personal tooling for interactive sessions.
- **The orchestrator runs on the person's machine, outside any sandbox.** It only plans, starts containers and records. Running it in CI or the cloud is later.
- **Each batch gets a `git clone --shared` of the person's checkout**, with its objects mounted read-only, not a worktree. A worktree shares the checkout's `.git/hooks` and `.git/config`. A hook or a `core.fsmonitor` written from inside the container would run on the host, outside every sandbox. A shared clone is as fast as a worktree and has its own `.git`. Package caches are shared volumes, since restoring dependencies costs more than cloning.
- **A container can reach only its own work**: a fine-grained token for the project's repo (contents and pull requests), the agent's subscription token, and the run folder. It gets no ssh-agent, no container socket and no merge rights. The network stays open in v1.
- **Run state is the factory's own**: a gitignored folder per run in the person's checkout, with each batch's plan, stage, cycle, findings per commit, journal and blocked question.

## Considered Options

- **swamp's `@swamp/software-factory` or `@swamp/stagecraft` as the state layer**: they define stages, gates and artifacts as data, with cycle limits, pinned definitions and tracker adapters. But neither runs or sandboxes an agent: a driver still has to be written. They'd also bring Deno and AGPL, and a swamp-club account for every collaborator, against "nothing to install beyond `npx`". We took their ideas instead: a cycle limit, a failed checkpoint's output as the next cycle's input, and approvals no agent can give.
- **nono as the sandbox**: fast and already set up, but macOS-only and personal (decision 1). It can't nest either, so the orchestrator couldn't run in a sandboxed session.
- **A worktree per batch**: cheapest, but the shared `.git` is a path from the container to the host.
- **A fresh clone from the remote**: safe, but slow on a large repo, and it needs the network for every batch.
- **The agent guesses instead of blocking**: keeps runs moving, but an assumption buried in a PR is easy to miss in review.

## Consequences

- `build` runs both interactively and headless. In a run, a question from the pack's implement blocks the batch instead of waiting for an answer.
- `babysit` gains short passes started by events on the PR, and may merge the default branch into its branch.
- Unattended runs support Claude Code only in v1. The release trial still covers interactive use in all four supported agents.
- Every session's event stream is captured, so `factory retro` can read what agents did, not only what they produced.
- A project needs a devcontainer that builds before it can use `factory run`.
