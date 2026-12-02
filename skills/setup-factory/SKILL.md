---
name: setup-factory
description: "Prepare a project for the factory: run factory init with the person's choices of release, pack, agents and issue tracker, fit the run contract to the project, propose the ruleset and the upgrade token secret, and leave the doctor passing. Use when the user wants to set up, adopt or install the factory in a repo."
---

# Set up the factory

`factory init` does the mechanical part: it writes the manifest, `factory.yaml`, scaffolds the check, serve, seed and dev scripts for a stack it has a template for (.NET + React), installs the pinned skills and the pack with the skills CLI, runs the pack's setup step, writes each listed agent's adapter (its session hook, and for Claude Code the skills mirror and a one-line `CLAUDE.md`), adds the CI workflow, the PR template and the devcontainer's skills restore, gitignores `.factory/` and each pinned skill by name (a skill of the project's own, committed under `.agents/skills/`, stays tracked), and ends with the doctor. This skill makes the choices around it with the person.

`factory` below is the CLI at the release being set up: `npx -y --allow-git=root 'github:lordalisat/software-factory#v<version>'`. Run it from the project's root, on a branch of its own. To try an unreleased fix instead, the person gives a full commit sha: run the CLI at `#<sha>`, and pass `--ref <sha>` to `factory init`.

## 1. Ask the person

- **Release**: the version to pin. Offer the latest tag (`git ls-remote --tags https://github.com/lordalisat/software-factory`).
- **Pack**: how the project writes its specs. Offer the release's packs; v1 has `pocock`.
- **Agents**: the supported agents people use on this project, from `claude-code`, `codex`, `opencode` and `pi`. Suggest those whose program is installed (`claude`, `codex`, `opencode`, `pi` on the PATH), as `factory init` does at a terminal.
- **The pack's setup options**: the `questions` in the pack's `pack.yaml` in the release, each a flag with its choices and default. The Pocock pack's asks for the issue tracker, local markdown files in the repo (the default) or GitHub issues: `--tracker markdown` or `--tracker github`; and for the shape of the domain docs, one glossary and ADR folder (the default) or one per context: `--domain single` or `--domain multi`.

A project that already has a `factory.yaml` keeps its own pack and agents; ask only about what it lacks.

Done when you have each answer.

## 2. Run `factory init`

Run `factory init --pack <pack> --agents <agent>,<agent> -- <the pack's setup options>`, with every answer as a flag (without `--pack` and `--agents` when the project has a `factory.yaml`). From your shell it asks nothing; it asks only at a person's terminal.

- **It stops with an error**: show the person the error and its fix, fix what you can with their agreement, and run it again. It's safe to rerun: it keeps the project's own files and merges its hooks into the agents' settings.
- **It finishes**: it prints two proposals and the doctor's lines. Go on.
- **It prints a `!` note**: when it added its section to the project's own `AGENTS.md`, show the person any steps before a PR there, which `open-pr` and `implement-and-review` now do, and remove them with their agreement. A note about `run.test-one` is for step 3.

Done when it exits, 0 or 1, after printing the doctor's lines.

## 3. Fit the run contract

The manifest's `run` section names one command per role: `check`, `serve` and `serve-stop` (for an app or service, a UI or a backend; a CLI or a library leaves them out), `seed` (optional), `test-one` and `ui`, the widths the UI is reviewed at. `init` wrote a default for each script the project has, named after the role. For a .NET + React project it also wrote those scripts, unless the project had them, with its solution, API, web app and database filled in at the top of each: check those lines with the person, and the serve script's `login` line when the app has sign-in. Its seed script runs one SQL file per state a screen can show, from the folder its usage names; offer to write the states the screens need. Otherwise read the project's own scripts and point each role at what it really runs, or write the missing script with the person. Set `ui` to the widths of the screens the project has, or leave it `[]` when it has none. When init warned about `test-one`, point it at the project's command that runs a single test.

Done when the doctor's `run contract` rule passes.

## 4. Propose the ruleset and the upgrade token secret

`init` printed commands it didn't run: creating a ruleset that requires the `factory` job on the default branch, with branches up to date, and setting the `FACTORY_UPGRADE_TOKEN` secret, which lets the scheduled upgrade PR start its checks. Show the person each and what it does. Run each only when the person says yes, and only they can make the token. Never apply either without asking.

Done when the person has applied each, or said they will.

## 5. Leave the doctor passing

Run `factory doctor`. Fix each `✗` line as its fix says, and run it again. A `skills lock` line naming a skill folder the project commits, named like one the release pins, goes away by renaming the project's skill: its folder and the `name:` in its `SKILL.md`. A rule the project can't pass yet becomes an accepted exception in the manifest only with the person's agreement and a reason.

Commit the setup and open its PR the way the project opens PRs; `open-pr` needs a batch, and setup isn't one.

Done when the doctor passes and the setup is committed.
