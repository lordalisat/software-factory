# Upgrading

What a project must change when it moves to a release, newest last. `factory upgrade` copies the section of each release it crosses into the upgrade PR's body.

Releases follow semver. Every major version has a section here, and so does any other release a project must change something for; a release that needs nothing from a project has none. A section is headed with the release's tag, such as `## v1.0.0`, and says what to change and how to check it.

The skills, the lock, the CI workflows and the agents' adapters need no section: `factory upgrade` moves them itself.
