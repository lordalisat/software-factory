# 29: One batch in a container

**What to build:** `factory run` given one batch builds it to a PR without the person: `build` headless, in a fresh container from the project's devcontainer. The batch's code is a `git clone --shared` of the person's checkout, with its objects mounted read-only and the remote pointed at GitHub; package caches are shared volumes. The container gets a fine-grained token for the project's repo, the agent's subscription token and the run folder, and nothing else. Before starting, it refuses while the doctor fails, the devcontainer doesn't build, or a credential is missing, saying what to fix; readiness findings only warn. Each agent session's event stream is captured to the run folder, with the run's secrets redacted as it's written. Claude Code only. See ADR 0006 and spec decisions 23, 24 and 31.

**Blocked by:** 07 (Pinned skills in the example project), 14 (`factory review`), 17 (`build`), 18 (`open-pr`).

**Status:** ready-for-agent

- [ ] A batch of the example project reaches a PR with no one at the keyboard
- [ ] From inside the container, the person's checkout's `.git`, the ssh-agent and the container socket can't be reached, and merging fails (A19)
- [ ] A missing token, a failing doctor or a devcontainer that doesn't build stops it before any container starts, naming the fix
- [ ] Each session has a transcript in the run folder, and neither the token nor the agent credential appears in it (A24)
- [ ] A second batch on the same machine restores no package already in the shared cache
