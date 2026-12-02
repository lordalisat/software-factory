# Software Factory

The shared, versioned way we plan, build, review and improve software with coding agents, made portable across repos, people and agents. This repo holds all three parts: the backbone, the factory and the packs.

## Parts

**Backbone**:
The shared part that makes sure what's built is good and that everyone has the same tools: assurance, through checkpoints and CI, and distribution, through pins and installs.
_Avoid_: Factory (for this part), guardrails

**Factory**:
The shared process from a ready spec to a merged PR: the order of the checkpoints around a batch, opening the PR and babysitting it. It calls the pack's roles for the rest.
_Avoid_: Pipeline, workflow

**Pack**:
The method a project uses to write specs and organise work, such as the Pocock skills or OpenSpec: it writes the spec, and fills the factory's roles.
_Avoid_: Workflow pack, workflow

**Project**:
A repo that uses the backbone and the factory, with its own glossary, decisions, standards and specs.

**Upstream skill**:
A skill we don't own, installed in projects from its own source at the commit the release pins.

**Override**:
An owned skill that takes an upstream skill's name and wraps it, while the upstream skill is installed under a prefixed name the override calls.
_Avoid_: Fork (a fork copies upstream; an override calls it)

**Project skill**:
A skill of the project's own: a folder it commits under `.agents/skills/`, or an entry in its skills lock the release doesn't pin. The factory leaves it alone, but none may share the name of a skill the release pins.

**Shadowing**:
A personal skill with the same name as a skill the project pins, which some agents prefer over the project's.

## Assurance

**Checkpoint**:
A point where the factory asks the backbone whether work may go on, answered with pass or fail and findings.
_Avoid_: Gate (for the general idea)

**Spec ready**:
The checkpoint before building: an agent judges whether a spec has what's needed to build from.

**Before-PR checkpoint**:
The checkpoint before a PR is opened: the check, a run of any build environment the diff changes, and the code, experience and security reviews, run on the branch.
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
The manifest's commands for each role a project must fill: check, serve (for an app or service; a CLI or a library has none), seed, test one, and whether it has a UI.

**Check**:
The run contract role that runs everything a PR must pass, as CI runs it.
_Avoid_: using "check" for doctor results or a checkpoint

**Pack template**:
The starting point for one pack in a project: its pinned and owned skills, its roles, its setup step and its setup check.
_Avoid_: Adapter template

## The factory

**Batch**:
The work the factory takes on in one session and one PR: some tickets, or one OpenSpec change.

**Role**:
A step of the factory's process that the pack fills with one of its skills, named in the pack template: next batch, implement, close and, optionally, spec check.
_Avoid_: hook, binding

**Next batch**:
The role that proposes what to build next, with the spec's path.

**Implement** (role):
The role that builds a batch, such as Pocock's `implement` or OpenSpec's `apply`.

**Close**:
The role that makes a batch's closing changes in its PR, such as marking tickets resolved or archiving a change, and returns the PR's closing lines.

**Spec check**:
An optional role: a mechanical check of a spec that runs before spec ready.

**Build**:
The factory skill that takes a batch from next batch to an open PR: it agrees the batch and checks the spec, then hands the batch to implement-and-review and open-pr.
_Avoid_: ship

**Implement and review**:
The factory skill that runs the implement role on a batch or a list of fixes, then the before-PR checkpoint, sending its findings back to the implement role until it's clean. `build` and babysitting both go through it.

**Babysitting**:
Watching an open PR until it's merged, closed or idle, fixing failing checks and answering review comments. It's done in **passes**: one look at the PR that handles what's new on it, then reports.

## Runs

**Run**:
One `factory run`: a list of batches the person approved once, each built headless in its own container.
_Avoid_: Job, pipeline

**Blocked**:
A batch in a run that stopped on a question for the person, until `factory answer`.

**Paused**:
A batch in a run that stopped because the agent hit its usage limit, until the run resumes.

**Impact**:
The label (low, medium, high) the before-PR checkpoint gives a PR, with its reason.
_Avoid_: Severity, risk

**Readiness**:
How well a project is set up for agents to build good code, reported by `factory readiness` as ranked findings. Unlike the doctor, it never fails.

**Digest**:
The mechanical summary of a run's transcripts that `factory retro` starts from.

## Agents

**Supported agent**:
A coding agent each release is tried with: Claude Code, Codex, OpenCode and Pi.

**Agent adapter**:
The few files one agent needs beyond the agent-neutral core.

**Headless session**:
One prompt a supported agent runs with no person at the keyboard, such as a `factory review`. In CI it gets only the API keys it runs on, and its output has the job's secrets redacted.

**Workflow**:
A CI workflow, and only that.
