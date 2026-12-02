# Upgrading

What a project must change when it moves to a release, newest last. `factory upgrade` copies the section of each release it crosses into the upgrade PR's body.

Releases follow semver. Every major version has a section here, and so does any other release a project must change something for; a release that needs nothing from a project has none. A section is headed with the release's tag, such as `## v1.0.0`, and says what to change and how to check it.

The skills, the lock, the CI workflows and the agents' adapters need no section: `factory upgrade` moves them itself.

## v0.2.0

- A project rule that a change to the build environment must show output of it running (`devcontainer up`, `docker build`, a CI run) can go from its standards: the before-PR checkpoint's `## Environment` section does it now. Results recorded by an earlier release have no such section; `factory before-pr show` still reads them, and a PR opened on them says no environment run was recorded.
