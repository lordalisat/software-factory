# Software Factory

The shared, versioned way we plan, build, review and improve software with coding agents, made portable across repos, people and agents. This repo holds all three parts: the backbone, the factory and the packs.

## Parts

**Backbone**:
The shared part that makes sure what's built is good and that everyone has the same tools: assurance, through checkpoints and CI, and distribution, through pins and installs.
_Avoid_: Factory (for this part), guardrails

**Factory**:
The shared process from a ready spec to a merged PR: tickets, what can be picked up, batches, implementing and opening the PR.
_Avoid_: Pipeline, workflow

**Pack**:
The method a project uses to write a spec, such as the Pocock skills or OpenSpec. It ends at a spec.
_Avoid_: Workflow pack, workflow

**Project**:
A repo that uses the backbone and the factory, with its own glossary, decisions, standards and specs.

**Upstream skill**:
A skill we don't own, installed in projects from its own source at the commit the release pins.

**Override**:
An owned skill that takes an upstream skill's name and wraps it, while the upstream skill is installed under a prefixed name the override calls.
_Avoid_: Fork (a fork copies upstream; an override calls it)

**Shadowing**:
A personal skill with the same name as a skill the project pins, which some agents prefer over the project's.

## Assurance

**Checkpoint**:
A point where the factory asks the backbone whether work may go on, answered with pass or fail and findings.
_Avoid_: Gate (for the general idea)

**Spec ready**:
The checkpoint before building: an agent judges whether a spec has what's needed to build from.

**Before-PR checkpoint**:
The checkpoint before a PR is opened: the check and the code, experience and security reviews, run on the branch.
_Avoid_: Gate, ship-check

**Doctor**:
The structural conformance check of a project: manifest, commands, lock, CI, agent instructions and the pack's setup. It doesn't run the check.

**Conformance rule**:
One thing the doctor verifies, reported as one line with a fix when it fails.
_Avoid_: check

**Accepted exception**:
A conformance rule a project is excused from, listed with a reason in the manifest; the list may shrink but never grow.

## The manifest

**Manifest**:
The one machine-readable file at a project's root that states its release, its pack, its run contract and its agents.

**Run contract**:
The manifest's commands for each role a project must fill: check, serve, seed, test one, and whether it has a UI.

**Check**:
The run contract role that runs everything a PR must pass, as CI runs it.
_Avoid_: using "check" for doctor results or a checkpoint

**Pack template**:
The starting point for one pack in a project: its pinned skills, its setup step and its setup check.
_Avoid_: Adapter template

## The factory

**Batch**:
The tickets the factory takes on in one session and one PR.

**Babysitting**:
Watching an open PR until it's merged or closed, fixing CI failures and answering review comments.

## Agents

**Supported agent**:
A coding agent each release is tried with: Claude Code, Codex, OpenCode and Pi.

**Agent adapter**:
The few files one agent needs beyond the agent-neutral core.

**Workflow**:
A CI workflow, and only that.
