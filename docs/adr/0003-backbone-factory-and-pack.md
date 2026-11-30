# The backbone, the factory and the pack are separate parts that meet at checkpoints

The first design put everything shared into one "factory" and made the process per project, as the pack. That mixed two jobs: making sure what's built is good, and organising how work flows. It also forced the shared parts to read process data. The doctor needed a `pack.active` command to know which specs were in flight. We split it into three parts:
- the **backbone**: assurance and distribution, shared;
- the **factory**: the process from a ready spec to a merged PR, shared;
- the **pack**: the spec method, chosen per project, ending at a spec.

(Amended by [ADR 0005](0005-packs-fill-the-factorys-roles.md): cutting, building and closing work moved to the pack, which fills roles the factory calls.)

The factory calls the backbone only at **checkpoints**: spec ready, and before-PR. CI enforces the bar at merge. The spec's path is passed in at each checkpoint and recorded in the PR, so the backbone never reads tickets or a pack's layout, and the manifest has no pack binding.

## Considered Options

- **The process as the pack, chosen per project**: each method keeps its own tickets and flow. But batching, implementing and opening PRs would be reimplemented per pack, and "every PR is reviewed" would depend on each pack.
- **A separate distribution layer**: cleaner on paper, but a layer nobody wants for its own sake. Same tools for everyone is itself an assurance guarantee, so distribution sits in the backbone.
- **A separate repo per part**: independent releases, but three repos and three pins before v1 has shipped. All three live in this repo, and the backbone's code never imports a pack's.

## Consequences

- A pack template supplies a setup step and a setup check, so the doctor checks a pack's setup without knowing its layout.
- The reviews run once, at the end of building (`build`, since ADR 0005). `open-pr` requires results for the current commit and doesn't rerun them. (Amended 2026-11-30: when the branch has changed since the checkpoint last ran, `open-pr` runs it again, as spec decision 9 says, rather than refusing.)
- The `factory` CLI is backbone tooling despite its name. Renaming it is deferred.
