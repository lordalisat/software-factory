# Software Factory

The shared, versioned way we plan, build, review and improve software with coding agents, made portable across repos, people and agents.

## Layers

**Factory**:
This repo: the factory skills, the `factory` CLI, the CI workflow and the templates, released as versions that each repo pins.

**Factory skill**:
A skill every factory repo gets at the factory's version, whatever its pack.

**Upstream skill**:
A skill the factory doesn't own, installed in projects from its own source at the commit the factory version pins.

**Override**:
A factory skill that takes an upstream skill's name and wraps it, while the upstream skill is installed under a prefixed name the override calls.
_Avoid_: Fork (a fork copies upstream; an override calls it)

**Shadowing**:
A personal skill with the same name as a skill the project pins, which some agents prefer over the project's.

**Pack**:
The planning and implementation method a repo uses, such as the Pocock planning skills or OpenSpec.
_Avoid_: Workflow pack, workflow

**Project**:
A repo that uses the factory, with its own glossary, decisions, standards and specs.

## The manifest

**Manifest**:
The one machine-readable file at a project's root that states its factory version, pack, run contract and pack binding.

**Run contract**:
The manifest's commands for each role a project must fill: check, serve, seed, test one, and whether it has a UI.

**Check**:
The run contract role that runs everything a PR must pass, as CI runs it.
_Avoid_: using "check" for doctor results or the gate

**Pack binding**:
The manifest's answer to where the pack keeps a branch's spec, which specs are active, their acceptance criteria and their work items, and which commands plan and build.
_Avoid_: Workflow adapter

**Active spec**:
A spec the pack says is still being worked on, which the doctor requires to have acceptance criteria. The pack binding's `active` command lists them.

**Pack template**:
The factory's starting point for one pack's binding, filled in when a project is set up.
_Avoid_: Adapter template

## Adherence

**Doctor**:
The structural conformance check of a project against the factory: manifest, commands, lock, CI and agent instructions. It doesn't run the check.

**Conformance rule**:
One thing the doctor verifies, reported as one line with a fix when it fails.
_Avoid_: check

**Accepted exception**:
A conformance rule a project is excused from, listed with a reason in the manifest; the list may shrink but never grow.

**Gate**:
What must pass before a PR is opened: the check plus acceptance coverage.
_Avoid_: ship-check

**Acceptance coverage**:
Whether every acceptance criterion of a branch's spec has a test that names it.

**Ship**:
The one way finished work becomes a PR: the gate, the reviews, and the PR body with their findings.

**Workflow**:
A CI workflow, and only that.

## Agents

**Supported agent**:
A coding agent each factory release is tried with: Claude Code, Codex, OpenCode and Pi.

**Agent adapter**:
The few files one agent needs beyond the agent-neutral core.
