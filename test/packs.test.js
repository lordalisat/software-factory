import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stringify } from 'yaml';
import { doctor } from '../src/doctor.js';
import { packNames, packTemplate, roleProblems, setupStep } from '../src/packs.js';
import { project } from './fixtures.js';

const repo = fileURLToPath(new URL('..', import.meta.url));

test('no backbone code imports from packs/ or names a pack (A7)', () => {
  const files = (dir) =>
    readdirSync(join(repo, dir), { withFileTypes: true, recursive: true })
      .filter((e) => e.isFile() && e.name.endsWith('.js'))
      .map((e) => join(e.parentPath, e.name));
  for (const file of [...files('src'), ...files('bin')]) {
    const text = readFileSync(file, 'utf8');
    for (const name of packNames()) assert.doesNotMatch(text, new RegExp(name, 'i'), `${file} names the ${name} pack`);
    assert.doesNotMatch(text, /(?:from|import\()\s*['"][^'"]*packs\//, `${file} imports from packs/`);
  }
});

test("every pack's roles name a skill the release pins or the pack owns, for that pack", () => {
  assert.ok(packNames().length);
  for (const name of packNames()) assert.deepEqual(roleProblems(packTemplate(name)), [], name);
});

test('the Pocock pack fills next batch with batch, implement with implement, and close, with no spec check', () => {
  const { roles, owned } = packTemplate('pocock');
  assert.deepEqual(roles, { 'next-batch': 'batch', implement: 'implement', close: 'close-batch' });
  assert.ok(owned.includes('batch') && owned.includes('close-batch'));
});

/** A packs root holding one pack, `pocock`, with `template` as its pack.yaml and `files` (executable) beside it. */
function packsRoot(template, files = {}) {
  const root = mkdtempSync(join(tmpdir(), 'packs-'));
  const dir = join(root, 'pocock');
  mkdirSync(join(dir, 'skills', 'own'), { recursive: true });
  writeFileSync(join(dir, 'skills', 'own', 'SKILL.md'), '---\nname: own\n---\n');
  writeFileSync(join(dir, 'pack.yaml'), stringify(template));
  for (const [path, body] of Object.entries(files)) writeFileSync(join(dir, path), body, { mode: 0o755 });
  return root;
}

const fixturePack = (roles, files) =>
  packsRoot(
    {
      pins: packTemplate('pocock').pins.map(({ name, source, commit }) => ({ name, source, commit })),
      roles,
      setup: 'setup.sh',
      'setup-check': 'check.sh',
    },
    { 'setup.sh': '#!/bin/sh\ntouch set-up\n', 'check.sh': '#!/bin/sh\n[ -e set-up ]\n', ...files },
  );

test("a role naming a skill the release doesn't pin or the pack doesn't own, for that pack, fails the doctor", () => {
  const root = fixturePack({ 'next-batch': 'own', implement: 'tdd', close: 'nowhere' });
  const result = doctor(project(), { packs: root }).find((r) => r.rule === 'pack roles');

  assert.equal(result.status, 'fail');
  assert.deepEqual(
    result.problems.map((p) => p.message),
    [
      "the pocock pack's implement role names tdd, which the release doesn't pin and the pack doesn't own, for the pocock pack",
      "the pocock pack's close role names nowhere, which the release doesn't pin and the pack doesn't own, for the pocock pack",
    ],
  );
  assert.match(result.problems[0].fix, /pocock pack template/);
});

test('a pack template missing a required role, or naming an unknown one, fails', () => {
  const problems = roleProblems(packTemplate('pocock', fixturePack({ implement: 'implement', 'clean-up': 'own' })));

  assert.deepEqual(
    problems.map((p) => p.message),
    [
      "the pocock pack names no skill for the next-batch role",
      "the pocock pack names no skill for the close role",
      "the pocock pack names clean-up, which isn't a role; the roles are next-batch, implement, close, spec-check",
    ],
  );
});

test("the pack setup rule runs the pack's setup check and reports its problems and fixes", () => {
  const root = fixturePack(packTemplate('pocock').roles, {
    'check.sh': '#!/bin/sh\necho "notes.md is missing"\necho "  fix: write notes.md"\necho "tracker is wrong"\nexit 1\n',
  });
  const result = doctor(project(), { packs: root }).find((r) => r.rule === 'pack setup');

  assert.equal(result.status, 'fail');
  assert.deepEqual(
    result.problems.map(({ message, fix }) => ({ message, fix })),
    [
      { message: 'notes.md is missing', fix: 'write notes.md' },
      { message: 'tracker is wrong', fix: "run the pocock pack's setup step" },
    ],
  );
});

test('a project missing the Pocock tracker docs fails the pack setup rule; after the setup step it passes', () => {
  const dir = project();
  rmSync(join(dir, 'docs'), { recursive: true, force: true });

  const before = doctor(dir).find((r) => r.rule === 'pack setup');
  assert.equal(before.status, 'fail');
  assert.deepEqual(
    before.problems.map((p) => p.message),
    ['docs/agents/issue-tracker.md is missing', 'docs/agents/triage-labels.md is missing'],
  );
  assert.match(before.problems[0].fix, /setup step/);

  setupStep('pocock', dir);
  assert.equal(doctor(dir).find((r) => r.rule === 'pack setup').status, 'pass');
  assert.match(readFileSync(join(dir, 'docs/agents/issue-tracker.md'), 'utf8'), /## Wayfinding operations/);
});

test('the Pocock setup step writes the GitHub tracker on request, and never overwrites a doc', () => {
  const dir = project();
  rmSync(join(dir, 'docs'), { recursive: true, force: true });
  setupStep('pocock', dir, ['--tracker', 'github']);
  assert.match(readFileSync(join(dir, 'docs/agents/issue-tracker.md'), 'utf8'), /# Issue tracker: GitHub/);

  writeFileSync(join(dir, 'docs/agents/triage-labels.md'), 'ours');
  setupStep('pocock', dir);
  assert.equal(readFileSync(join(dir, 'docs/agents/triage-labels.md'), 'utf8'), 'ours');
  assert.match(readFileSync(join(dir, 'docs/agents/issue-tracker.md'), 'utf8'), /# Issue tracker: GitHub/);
});

test('a tracker doc without wayfinding operations fails the Pocock setup check', () => {
  const dir = project();
  writeFileSync(join(dir, 'docs/agents/issue-tracker.md'), '# Issue tracker\n');
  const result = doctor(dir).find((r) => r.rule === 'pack setup');

  assert.equal(result.status, 'fail');
  assert.deepEqual(result.problems.map((p) => p.message), ['docs/agents/issue-tracker.md has no ## Wayfinding operations section']);
});

const close = (dir, ...batch) =>
  execFileSync(process.execPath, [join(packTemplate('pocock').dir, 'skills/close-batch/close.js'), ...batch], {
    cwd: dir,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });

test("close marks the batch's markdown tickets resolved and returns their paths", () => {
  const dir = mkdtempSync(join(tmpdir(), 'close-'));
  mkdirSync(join(dir, 'issues'));
  writeFileSync(join(dir, 'issues/01-a.md'), '# 01: A\n\n**Status:** ready-for-agent\n\n- [ ] a\n');
  writeFileSync(join(dir, 'issues/02-b.md'), '# 02: B\n\nStatus: claimed\n');
  writeFileSync(join(dir, 'issues/03-c.md'), '# 03: C\n\nNo status yet.\n');

  const out = close(dir, 'issues/01-a.md', 'issues/02-b.md', 'issues/03-c.md');

  assert.equal(out, 'issues/01-a.md\nissues/02-b.md\nissues/03-c.md\n');
  assert.equal(readFileSync(join(dir, 'issues/01-a.md'), 'utf8'), '# 01: A\n\n**Status:** resolved\n\n- [ ] a\n');
  assert.equal(readFileSync(join(dir, 'issues/02-b.md'), 'utf8'), '# 02: B\n\nStatus: resolved\n');
  assert.equal(readFileSync(join(dir, 'issues/03-c.md'), 'utf8'), '# 03: C\n\nStatus: resolved\n\nNo status yet.\n');
});

test('close with GitHub issues changes no files and returns Closes #N lines', () => {
  const dir = mkdtempSync(join(tmpdir(), 'close-'));
  const out = close(dir, '#12', '34');

  assert.equal(out, 'Closes #12\nCloses #34\n');
  assert.deepEqual(readdirSync(dir), []);
});

test('close refuses a ticket path that does not exist, changing nothing', () => {
  const dir = mkdtempSync(join(tmpdir(), 'close-'));
  writeFileSync(join(dir, 'a.md'), 'Status: open\n');
  assert.throws(() => close(dir, 'a.md', 'missing.md'), /missing\.md/);
  assert.equal(readFileSync(join(dir, 'a.md'), 'utf8'), 'Status: open\n');
  assert.ok(!existsSync(join(dir, 'missing.md')));
});
