import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { doctor as runDoctor } from '../src/doctor.js';
import { init } from '../src/init.js';
import { loadRelease, thisRelease } from '../src/release.js';
import { upgrade } from '../src/upgrade.js';
import { home, skillsCli, validScripts } from './fixtures.js';

const current = thisRelease();
const read = (dir, path) => readFileSync(join(dir, path), 'utf8');
const notARepo = () => {
  throw new Error('fatal: not a git repository');
};
const quiet = { env: { HOME: home() }, out: () => {}, err: () => {}, git: notARepo };

/** The folder of a copy of this release, as `version`. */
function copyRelease(version) {
  const root = mkdtempSync(join(tmpdir(), 'factory-release-'));
  for (const path of ['package.json', 'pins.yaml', 'packs', 'skills', 'templates', 'adapters', 'UPGRADING.md']) {
    cpSync(join(current.root, path), join(root, path), { recursive: true });
  }
  const pkg = JSON.parse(read(root, 'package.json'));
  writeFileSync(join(root, 'package.json'), JSON.stringify({ ...pkg, version }));
  return root;
}

/** This release as 0.1.0, which the upgrade tests start from, whatever version this repo is at. */
const base = loadRelease(copyRelease('0.1.0'));

/**
 * A copy of this release as `version`, which moves the tdd pin to another commit, drops the grilling pin, changes
 * the CI workflow template, and adds `notes` to UPGRADING.md.
 */
function nextRelease(version, notes = '') {
  const root = copyRelease(version);
  const pins = read(root, 'pins.yaml')
    .replace(/- name: grilling\n(?: {2}.*\n)+/, '')
    .replace(/(- name: tdd\n(?: {2}.*\n)*? {2}commit: )\w+/, '$1aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
  writeFileSync(join(root, 'pins.yaml'), pins);
  writeFileSync(join(root, 'templates/factory.yml'), `${read(root, 'templates/factory.yml')}# ${version}\n`);
  writeFileSync(join(root, 'UPGRADING.md'), `${read(root, 'UPGRADING.md')}${notes}`);
  return loadRelease(root);
}

/** A project that `factory init` set up at `base`, 0.1.0, with the fake skills CLI. */
async function initialised() {
  const dir = mkdtempSync(join(tmpdir(), 'factory-upgrade-'));
  for (const [name, body] of Object.entries(validScripts)) writeFileSync(join(dir, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  assert.equal(await init([], { cwd: dir, ...quiet, run: skillsCli({ release: base }).run, release: base }), 0);
  return dir;
}

/** `factory upgrade <args>` in `dir` from `release`, with the fake skills CLI of that release. */
function runUpgrade(dir, release, args = []) {
  let out = '';
  let err = '';
  const cli = skillsCli({ release });
  const status = upgrade(args, { ...quiet, cwd: dir, out: (s) => (out += s), err: (s) => (err += s), run: cli.run, release });
  return { status, out, err, calls: cli.calls };
}

const failing = (dir, release) =>
  runDoctor(dir, { home: home(), release, git: notARepo }).filter((r) => !['pass', 'skip'].includes(r.status));

test('after factory upgrade, the doctor passes at the new release', async () => {
  const dir = await initialised();
  const next = nextRelease('0.2.0');
  assert.notDeepEqual(failing(dir, next), [], 'the old project fails the new release');

  const { status, out } = runUpgrade(dir, next);

  assert.equal(status, 0, out);
  assert.deepEqual(failing(dir, next), []);
  assert.match(out, /^✓ CI workflow$/m, 'it ends with the doctor');
});

test("upgrade rewrites an earlier release's reviewer agent, and stops on the project's own", async () => {
  const dir = await initialised();
  const agent = join(dir, '.claude/agents/reviewer.md');
  writeFileSync(agent, read(dir, '.claude/agents/reviewer.md').replace(/\n---\n[\s\S]*$/, '\n---\nAn earlier body.\n'));

  assert.equal(runUpgrade(dir, nextRelease('0.2.0')).status, 0);
  assert.equal(readFileSync(agent, 'utf8'), read(base.root, 'adapters/claude-code/agents/reviewer.md'));

  writeFileSync(agent, '---\nname: reviewer\n---\nOurs.\n');
  const { status, err } = runUpgrade(dir, nextRelease('0.3.0'));
  assert.equal(status, 1);
  assert.match(err, /upgrade stopped, having written nothing: the project has its own \.claude\/agents\/reviewer\.md/);
  assert.match(read(dir, 'factory.yaml'), /^factory: 0\.2\.0$/m);
});

test('upgrade moves the manifest release, keeping the rest of the manifest as it was', async () => {
  const dir = await initialised();
  writeFileSync(join(dir, 'factory.yaml'), read(dir, 'factory.yaml').replace('factory: 0.1.0', 'factory: 0.1.0 # pinned\n# ours'));

  runUpgrade(dir, nextRelease('0.2.0'));

  assert.match(read(dir, 'factory.yaml'), /^factory: 0\.2\.0 # pinned\n# ours\npack: pocock\n/);
});

test('upgrade moves the lock: a moved pin, owned skills at the new tag, and a dropped pin removed', async () => {
  const dir = await initialised();

  const { calls } = runUpgrade(dir, nextRelease('0.2.0'));

  const lock = JSON.parse(read(dir, 'skills-lock.json')).skills;
  assert.equal(lock.tdd.commit, 'a'.repeat(40));
  assert.equal(lock.build.ref, 'v0.2.0');
  assert.ok(!lock.grilling);
  const remove = calls.find((c) => c.args[2] === 'remove');
  assert.deepEqual(remove.args, ['--yes', 'skills@1.9.0', 'remove', 'grilling', '--agent', 'claude-code', 'codex', 'opencode', 'pi', '-y']);
});

test("upgrade removes only the pins the old release had, never the project's own lock entries", async () => {
  const dir = await initialised();
  const lock = JSON.parse(read(dir, 'skills-lock.json'));
  lock.skills['ui-sdk'] = { source: 'vercel-labs/ui', ref: 'main', sourceType: 'github', computedHash: 'abc' };
  writeFileSync(join(dir, 'skills-lock.json'), JSON.stringify(lock));

  const { status, out, calls } = runUpgrade(dir, nextRelease('0.2.0'));

  assert.equal(status, 0, out);
  assert.ok(JSON.parse(read(dir, 'skills-lock.json')).skills['ui-sdk']);
  assert.deepEqual(calls.find((c) => c.args[2] === 'remove').args.slice(3, 4), ['grilling']);
});

test('upgrade rewrites the .gitignore block of pinned skills, so a dropped pin is no longer ignored', async () => {
  const dir = await initialised();
  assert.ok(read(dir, '.gitignore').split('\n').includes('.agents/skills/grilling'));

  runUpgrade(dir, nextRelease('0.2.0'));

  const lines = read(dir, '.gitignore').split('\n');
  assert.ok(!lines.includes('.agents/skills/grilling') && !lines.includes('.claude/skills/grilling'));
  assert.ok(lines.includes('.agents/skills/tdd') && lines.includes('.claude/skills/tdd'));
});

test("upgrade gitignores Claude Code's worktrees for a project that listed claude-code before init did", async () => {
  const dir = await initialised();
  writeFileSync(join(dir, '.gitignore'), read(dir, '.gitignore').replace('.claude/worktrees/\n', ''));

  runUpgrade(dir, nextRelease('0.2.0'));

  assert.ok(read(dir, '.gitignore').split('\n').includes('.claude/worktrees/'));
});

test("upgrade from a release before the block takes every lock entry as the old release's, as its doctor allowed no other", async () => {
  const dir = await initialised();
  writeFileSync(join(dir, '.gitignore'), '.factory/\n.agents/skills/\n.claude/skills/*\n');

  const { calls } = runUpgrade(dir, nextRelease('0.2.0'));

  assert.deepEqual(calls.find((c) => c.args[2] === 'remove').args.slice(3, 4), ['grilling']);
  const lines = read(dir, '.gitignore').split('\n');
  assert.ok(!lines.includes('.agents/skills/') && !lines.includes('.claude/skills/*'));
  assert.ok(lines.includes('.agents/skills/tdd'));
});

test("after upgrade, a project's own committed skill reaches Claude Code, and the doctor passes", async () => {
  const dir = await initialised();
  mkdirSync(join(dir, '.agents/skills/deploy'), { recursive: true });
  writeFileSync(join(dir, '.agents/skills/deploy/SKILL.md'), '---\nname: deploy\n---\n');
  const next = nextRelease('0.2.0');

  const { status, out } = runUpgrade(dir, next);

  assert.equal(status, 0, out);
  assert.equal(readlinkSync(join(dir, '.claude/skills/deploy')), '../../.agents/skills/deploy');
  assert.deepEqual(failing(dir, next), []);
});

test('upgrade replaces the CI workflow copies with the new release templates', async () => {
  const dir = await initialised();
  const next = nextRelease('0.2.0');

  runUpgrade(dir, next);

  for (const [path, { text }] of Object.entries(next.workflows)) assert.equal(read(dir, path), text, path);
});

test('upgrade writes the PR body: the move, and the notes of each release it crosses', async () => {
  const dir = await initialised();
  const notes = '\n## v0.2.0\n\nRename run.check.\n\n## v0.3.0\n\nNothing.\n';

  runUpgrade(dir, nextRelease('0.2.0', notes));

  const body = read(dir, '.factory/upgrade-pr.md');
  assert.match(body, /factory 0\.1\.0 to 0\.2\.0/);
  assert.match(body, /## v0\.2\.0\n\nRename run\.check\./);
  assert.doesNotMatch(body, /v0\.3\.0/);
});

test("a major version's PR body says the project must change what its notes say", async () => {
  const dir = await initialised();

  runUpgrade(dir, nextRelease('1.0.0', '\n## v1.0.0\n\nMove run.ui under run.review.\n'));

  const body = read(dir, '.factory/upgrade-pr.md');
  assert.match(body, /major version/i);
  assert.match(body, /## v1\.0\.0\n\nMove run\.ui under run\.review\./);
});

test('when the doctor fails at the new release, upgrade still writes the PR body, with the failures', async () => {
  const dir = await initialised();
  rmSync(join(dir, 'serve'));

  const { status } = runUpgrade(dir, nextRelease('0.2.0'));

  assert.equal(status, 1);
  assert.match(read(dir, '.factory/upgrade-pr.md'), /✗ run contract: run\.serve/);
});

test('upgrade refuses to move a project back to an older release, and needs a manifest', async () => {
  const dir = await initialised();
  writeFileSync(join(dir, 'factory.yaml'), read(dir, 'factory.yaml').replace('factory: 0.1.0', 'factory: 0.3.0'));

  const back = runUpgrade(dir, nextRelease('0.2.0'));
  assert.equal(back.status, 1);
  assert.match(back.err, /factory\.yaml pins factory 0\.3\.0, which is newer than 0\.2\.0/);
  assert.deepEqual(back.calls, []);

  const none = runUpgrade(mkdtempSync(join(tmpdir(), 'factory-upgrade-')), nextRelease('0.2.0'));
  assert.equal(none.status, 1);
  assert.match(none.err, /factory\.yaml is missing; .*factory init/);
});

test('upgrade stops when the skills CLI fails, before touching the manifest', async () => {
  const dir = await initialised();
  const before = read(dir, 'factory.yaml');
  let err = '';
  const status = upgrade([], { ...quiet, cwd: dir, err: (s) => (err += s), run: skillsCli({ status: 1 }).run, release: nextRelease('0.2.0') });

  assert.equal(status, 1);
  assert.match(err, /exited 1/);
  assert.equal(read(dir, 'factory.yaml'), before);
  assert.ok(!existsSync(join(dir, '.factory/upgrade-pr.md')));
});

test("a release candidate, which the agent trial runs, is older than its release: upgrade moves a project from it", async () => {
  const dir = mkdtempSync(join(tmpdir(), 'factory-upgrade-'));
  for (const [name, body] of Object.entries(validScripts)) writeFileSync(join(dir, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  const candidate = nextRelease('0.2.0-rc.1');
  assert.equal(await init([], { cwd: dir, ...quiet, run: skillsCli({ release: candidate }).run, release: candidate }), 0);
  assert.deepEqual(failing(dir, candidate), [], 'the doctor accepts a candidate pin');

  const back = runUpgrade(dir, nextRelease('0.1.0'));
  assert.equal(back.status, 1, 'a candidate is newer than the release before it');

  const { status, out, err } = runUpgrade(dir, nextRelease('0.2.0'));
  assert.equal(status, 0, out + err);
  assert.match(read(dir, 'factory.yaml'), /^factory: 0\.2\.0$/m);
  assert.equal(runUpgrade(dir, nextRelease('0.2.0-rc.2')).status, 1, 'a release is newer than its candidates');
});

const SHA = '0123456789abcdef0123456789abcdef01234567';

test('with --ref <sha>, upgrade moves a project to that commit of the factory: the manifest and the owned skills', async () => {
  const dir = await initialised();
  const next = nextRelease('0.2.0');

  const { status, out, err } = runUpgrade(dir, next, ['--ref', SHA]);

  assert.equal(status, 0, out + err);
  assert.match(read(dir, 'factory.yaml'), new RegExp(`^factory: "${SHA}"$`, 'm'), 'quoted, so YAML never reads a sha as a number');
  assert.equal(JSON.parse(read(dir, 'skills-lock.json')).skills.build.ref, SHA);
  assert.deepEqual(failing(dir, next), []);
  assert.match(read(dir, '.factory/upgrade-pr.md'), new RegExp(`factory 0\\.1\\.0 to ${SHA}`));
});

test('upgrade moves a project pinned to a commit to any release, and to a commit only with --ref', async () => {
  const dir = await initialised();
  runUpgrade(dir, nextRelease('0.2.0'), ['--ref', SHA]);

  const back = runUpgrade(dir, base);
  assert.equal(back.status, 0, back.err);
  assert.match(read(dir, 'factory.yaml'), /^factory: 0\.1\.0$/m);
  assert.equal(JSON.parse(read(dir, 'skills-lock.json')).skills.build.ref, 'v0.1.0');

  const bad = runUpgrade(dir, base, ['--ref', 'my-branch']);
  assert.equal(bad.status, 2);
  assert.match(bad.err, /--ref takes a full commit sha/);
});
