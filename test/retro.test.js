import { test } from 'node:test';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { pinsFor } from '../src/skills.js';

// The backbone's retro (ADR 0001, spec decision 16): carries the upstream retro's steps and routes each finding to its part.
const SKILL = new URL('../skills/retro/', import.meta.url).pathname;
const text = () => readFileSync(join(SKILL, 'SKILL.md'), 'utf8');
const front = () => text().match(/^---\n([\s\S]*?)\n---\n/)?.[1] ?? '';

test('the backbone owns retro, model-invoked by its name, so "run retro" reaches the override', () => {
  assert.match(front(), /^name: retro$/m);
  assert.match(front(), /^description: .*retro/m);
  assert.doesNotMatch(front(), /disable-model-invocation/);
  const owned = pinsFor('pocock').find((pin) => pin.name === 'retro');
  assert.equal(owned?.part, 'backbone');
  assert.equal(owned?.source, 'lordalisat/software-factory');
});

test('the example project locks the owned retro, and no upstream copy, which only a person may start', () => {
  const { skills } = JSON.parse(readFileSync(new URL('../example/skills-lock.json', import.meta.url), 'utf8'));
  assert.equal(skills.retro?.source, 'lordalisat/software-factory');
  assert.equal(skills['upstream-retro'], undefined);
});

test("retro carries the upstream retro's steps and names a part and a destination for every finding (A9)", () => {
  const body = text();
  assert.doesNotMatch(body, /upstream-retro/);
  assert.match(body, /mattpocock\/skills/);
  for (const category of ['Navigation', 'Automated checks', 'Coding standards', 'Tool economy', 'Information access']) assert.ok(body.includes(`**${category}**`), category);
  for (const part of ['project', 'pack', 'factory', 'backbone']) assert.match(body, new RegExp(`\\*\\*${part}\\*\\*`, 'i'));
  assert.match(body, /part:/);
  assert.match(body, /goes to:/);
  assert.match(body, /needs-triage/);
  assert.match(body, /finding\.js/);
  assert.match(body, /ready to paste/);
});

// finding.js, with gh stubbed: no test opens a real issue.

const FINDING = `# spec-review misses a missing acceptance criterion

**Part**: backbone
**Project**: acme/shop, PR https://example.test/acme/shop/pull/7
**What happened**: spec-review passed a spec with no acceptance criteria; the reviewer on the PR caught it.
**Evidence**:
> spec-review: pass
**Proposed change**: add a rule to spec-review's REVIEW.md that fails a spec without acceptance criteria.
`;

function stubGh(status = 0) {
  const dir = mkdtempSync(join(tmpdir(), 'retro-stubs-'));
  const calls = join(dir, 'calls');
  writeFileSync(
    join(dir, 'gh'),
    `#!${process.execPath}
const { appendFileSync, readFileSync } = process.getBuiltinModule('node:fs');
appendFileSync(${JSON.stringify(calls)}, JSON.stringify({ args: process.argv.slice(2), stdin: readFileSync(0, 'utf8') }) + '\\n');
if (${status}) { process.stderr.write('HTTP 403: no access\\n'); process.exit(${status}); }
process.stdout.write('https://example.test/lordalisat/software-factory/issues/42\\n');
`,
    { mode: 0o755 },
  );
  return { dir, calls: () => (existsSync(calls) ? readFileSync(calls, 'utf8').trim().split('\n').map(JSON.parse) : []) };
}

function file(finding = FINDING) {
  const path = join(mkdtempSync(join(tmpdir(), 'retro-finding-')), 'finding.md');
  writeFileSync(path, finding);
  return path;
}

const fileFinding = (path, binDir) =>
  spawnSync(process.execPath, [join(SKILL, 'finding.js'), path], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${binDir}:/usr/bin:/bin` },
  });

test('a finding for the backbone opens a needs-triage issue on this repo, with its body', () => {
  const gh = stubGh();
  const { status, stdout } = fileFinding(file(), gh.dir);

  assert.equal(status, 0);
  assert.match(stdout, /issues\/42/);
  const [call] = gh.calls();
  assert.deepEqual(call.args, [
    'issue', 'create',
    '--repo', 'lordalisat/software-factory',
    '--label', 'needs-triage',
    '--title', 'spec-review misses a missing acceptance criterion',
    '--body-file', '-',
  ]);
  for (const field of ['**Part**: backbone', '**Project**: acme/shop', '**Evidence**', '**Proposed change**']) assert.ok(call.stdin.includes(field), field);
  assert.doesNotMatch(call.stdin, /^# /m);
});

test("where gh can't open the issue, it prints the issue ready to paste", () => {
  const gh = stubGh(1);
  const { status, stdout } = fileFinding(file(), gh.dir);

  assert.equal(status, 0);
  assert.match(stdout, /ready to paste/);
  assert.match(stdout, /https:\/\/github\.com\/lordalisat\/software-factory\/issues\/new/);
  assert.match(stdout, /Label: needs-triage/);
  assert.match(stdout, /Title: spec-review misses a missing acceptance criterion/);
  assert.match(stdout, /\*\*Proposed change\*\*: add a rule/);
  assert.match(stdout, /HTTP 403/);
});

test('without gh at all, it prints the issue ready to paste', () => {
  const empty = mkdtempSync(join(tmpdir(), 'retro-nogh-'));
  const { status, stdout } = fileFinding(file(), empty);

  assert.equal(status, 0);
  assert.match(stdout, /ready to paste/);
  assert.match(stdout, /\*\*Part\*\*: backbone/);
});

test('a finding missing the project, evidence, part or proposed change is refused, and gh never runs', () => {
  for (const field of ['Project', 'Evidence', 'Part', 'Proposed change']) {
    const gh = stubGh();
    const finding = FINDING.split('\n').filter((line) => !line.startsWith(`**${field}**`) && !(field === 'Evidence' && line.startsWith('>'))).join('\n');
    const { status, stderr } = fileFinding(file(finding), gh.dir);

    assert.equal(status, 1, field);
    assert.match(stderr, new RegExp(`\\*\\*${field}\\*\\*`), field);
    assert.deepEqual(gh.calls(), [], field);
  }
});

test("a finding for the project itself isn't an issue here", () => {
  const gh = stubGh();
  const { status, stderr } = fileFinding(file(FINDING.replace('**Part**: backbone', '**Part**: project')), gh.dir);

  assert.equal(status, 1);
  assert.match(stderr, /pack, factory or backbone/);
  assert.match(stderr, /standards, checks or scripts/);
  assert.deepEqual(gh.calls(), []);
});

test('a finding without a title is refused', () => {
  const gh = stubGh();
  const { status, stderr } = fileFinding(file(FINDING.replace(/^# .*\n/, '')), gh.dir);

  assert.equal(status, 1);
  assert.match(stderr, /title/);
  assert.deepEqual(gh.calls(), []);
});
