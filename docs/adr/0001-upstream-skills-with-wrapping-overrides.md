# Upstream skills are installed from upstream, and overrides wrap them

Projects install every upstream skill from its own source, at the commit the factory version pins, rather than from copies the factory re-publishes. When the factory needs to change one (`code-review` to find specs through the pack binding, `retro` to route findings to a layer), it ships an override: a skill that takes the canonical name and calls the upstream skill, which is installed under a prefixed name (`upstream-code-review`) with the skills CLI's `--rename`. We chose this so upstream improvements arrive by moving a pin, not by re-merging a fork, and so a reader of an override sees only the factory's difference.

**2026-12-02**: an override can't wrap an upstream skill only a person may start (`disable-model-invocation: true`), since an agent may not follow it. `retro` and the Pocock pack's `implement` now carry the upstream steps themselves, crediting upstream, and `upstream-retro` and `upstream-implement` are no longer pinned. Pins only a person may start are marked `userOnly: true`, and the doctor fails a role naming one.

## Considered Options

- **Re-publish upstream skills from the factory repo**: one source and one hash check per project, but the factory becomes a mirror to keep in sync, and the lock no longer shows where a skill really comes from.
- **Fork the skills that need changes**: full control, but every upstream change has to be diffed and merged by hand. Forks remain the fallback when a wrapper can't express the change, and they record their upstream commit.
- **Override under a prefixed name (`factory-code-review`) and keep upstream's name**: avoids renaming, but people and agents asking for "code-review" could get the upstream skill.

## Consequences

- A factory version lists the upstream source and commit of every skill it pins, and `factory init` and `factory upgrade` write exactly those entries into a project's lock. An upstream bump is a factory release.
- A release pins only the skills the factory's flow uses and what those call; general-purpose upstream skills stay in people's personal folders.
- An override depends on the shape of the upstream skill's output. The pin contains that risk, and the upgrade PR that moves the pin is where a break shows.
- The factory can't edit upstream wording, so the agent-neutrality lint fails only on owned skills and warns on upstream ones. The release trial in each supported agent is the real test.
- A personal skill with the same name as any pinned skill shadows it in some agents, so the shadowing rule covers every name in the lock, and `ship` refuses to run while a skill it uses is shadowed.
