# Upgrading

What a project must change when it moves to a release, newest last. `factory upgrade` copies the section of each release it crosses into the upgrade PR's body.

Releases follow semver. Every major version has a section here, and so does any other release a project must change something for; a release that needs nothing from a project has none. A section is headed with the release's tag, such as `## v1.0.0`, and says what to change and how to check it.

The skills, the lock, the CI workflows and the agents' adapters need no section: `factory upgrade` moves them itself.

## v0.2.0

- **Domain docs** (Pocock pack): the setup check now requires `docs/agents/domain.md`. `factory upgrade` runs the setup step, which writes a single-context one and its "Domain docs" pointer in AGENTS.md, keeping a doc and a pointer you already have. A multi-context project whose doc the upgrade wrote replaces it with `node <the release>/packs/pocock/setup.js --domain multi` after deleting it. Check: `factory doctor` passes the pack setup rule.
- **Reviewer agent** (Claude Code): the factory now writes `.claude/agents/reviewer.md`. If the project commits its own file of that name, `factory upgrade` stops: rename yours (its file and the `name:` in it), or delete it if it was only there to make the review skills use a lean reviewer. A personal `~/.claude/agents/reviewer.md` kept for the same reason can go too, though the project's file takes precedence anyway. Check: `factory doctor` passes the agent files rule.
