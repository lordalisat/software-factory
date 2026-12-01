import { test } from 'node:test';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { lintSkills } from '../src/lint.js';
import { AXES } from '../src/review.js';

// The backbone's and the factory's owned skills, one folder each.
const SKILLS = new URL('../skills/', import.meta.url).pathname;
const owned = () => (existsSync(SKILLS) ? readdirSync(SKILLS) : []);
const text = (skill) => readFileSync(join(SKILLS, skill, 'SKILL.md'), 'utf8');

test('the backbone owns spec-review, model-invoked by its name', () => {
  assert.ok(owned().includes('spec-review'));
  const front = text('spec-review').match(/^---\n([\s\S]*?)\n---\n/)?.[1] ?? '';
  assert.match(front, /^name: spec-review$/m);
  assert.match(front, /^description: .*spec/m);
  assert.doesNotMatch(front, /disable-model-invocation/);
});

test('spec-review takes the spec path and falls back to factory review for a fresh context', () => {
  const body = text('spec-review');
  assert.match(body, /spec's path/);
  assert.match(body, /fresh context/);
  assert.match(body, /`factory review spec-review <spec-path>`/);
});

test('the code-review override takes the canonical name and calls upstream-code-review (ADR 0001)', () => {
  const front = text('code-review').match(/^---\n([\s\S]*?)\n---\n/)?.[1] ?? '';
  assert.match(front, /^name: code-review$/m);
  assert.doesNotMatch(front, /disable-model-invocation/);
  const body = text('code-review');
  assert.match(body, /Run the `upstream-code-review` skill/);
  assert.match(body, /`\.agents\/skills\/upstream-code-review\/SKILL\.md`/);
});

test('the code-review override gives the Spec axis the spec it receives, and runs only Standards without one', () => {
  const body = text('code-review');
  assert.match(body, /spec's path/);
  assert.match(body, /only the Standards axis/);
  assert.match(body, /`factory review code-review \[<spec-path>\]`/);
});

test('the backbone owns experience-review and clean-up, model-invoked by their names', () => {
  for (const name of ['experience-review', 'clean-up']) {
    assert.ok(owned().includes(name), name);
    const front = text(name).match(/^---\n([\s\S]*?)\n---\n/)?.[1] ?? '';
    assert.match(front, new RegExp(`^name: ${name}$`, 'm'));
    assert.match(front, /^description: .+/m);
    assert.doesNotMatch(front, /disable-model-invocation/);
  }
});

test('experience-review reads the widths and commands from the run contract, and falls back to factory review', () => {
  const review = readFileSync(join(SKILLS, 'experience-review', 'REVIEW.md'), 'utf8');
  const all = text('experience-review') + review;
  assert.match(text('experience-review'), /`factory review experience-review`/);
  assert.match(all, /`run\.ui`/);
  for (const role of ['run.serve', 'run.serve-stop', 'run.seed']) assert.ok(review.includes(`\`${role}\``), role);
  assert.doesNotMatch(all, /\b(390|1280)\b|\d+×\d+/);
});

test('clean-up stops what serve started through the run contract', () => {
  assert.match(text('clean-up'), /`run\.serve-stop`/);
});

test('the factory owns build, model-invoked by its name', () => {
  const front = text('build').match(/^---\n([\s\S]*?)\n---\n/)?.[1] ?? '';
  assert.match(front, /^name: build$/m);
  assert.match(front, /^description: .+/m);
  assert.doesNotMatch(front, /disable-model-invocation/);
});

test("build reads the roles from the pinned release and names no pack's skill or path (ADR 0005)", () => {
  const body = text('build');
  assert.match(body, /`factory roles`/);
  for (const role of ['next-batch', 'implement', 'close', 'spec-check']) assert.match(body, new RegExp(`${role}`), role);
  const pocock = body.match(/pocock|packs\/|`batch`|close-batch|to-tickets|`triage`|frontier|`implement`/gi);
  assert.equal(pocock, null);
});

test('build refuses while a skill it uses is shadowed, naming every review it runs (A4)', () => {
  const body = text('build');
  const shadowed = body.split('\n').find((line) => line.includes('`factory find-shadowed`'));
  for (const skill of ['build', 'spec-review', 'code-review', 'upstream-code-review', 'experience-review', 'security-review', 'clean-up', 'open-pr']) {
    assert.ok(shadowed.includes(`\`${skill}\``), skill);
  }
});

test('build agrees the batch, then checks the spec before building, then runs the before-PR checkpoint (A6)', () => {
  const body = text('build');
  const order = ['Go on only on a yes', '`spec-review` skill', 'implement role with the batch', '`factory before-pr record', 'close role', 'Finish with the `open-pr` skill'];
  const at = order.map((phrase) => body.indexOf(phrase));
  assert.ok(at.every((i) => i >= 0), JSON.stringify(Object.fromEntries(order.map((p, i) => [p, at[i]]))));
  assert.deepEqual([...at].sort((a, b) => a - b), at);
  assert.match(body, /stop before writing any code/);
});

test("build's reviews fall back to factory review on axes it has (A12)", () => {
  const axes = [...text('build').matchAll(/`factory review ([\w-]+)/g)].map((m) => m[1]);
  assert.deepEqual(axes.sort(), ['code-review', 'experience-review', 'security']);
  for (const axis of axes) assert.ok(AXES[axis], axis);
});

test("no backbone or factory skill names a pack's or a project's paths, scripts or ports (A7)", () => {
  const files = readdirSync(SKILLS, { recursive: true }).filter((file) => file.endsWith('.md'));
  const named = files.flatMap((file) =>
    readFileSync(join(SKILLS, file), 'utf8')
      .split('\n')
      .flatMap((line, i) => {
        const match = line.match(/\.scratch|openspec\/|\.\/(check|serve|seed)\b|localhost:\d+|\bport \d+/);
        return match ? [`${file}:${i + 1}: ${match[0]}`] : [];
      }),
  );
  assert.deepEqual(named, []);
});

test('the owned skills pass the skill lint', () => {
  assert.deepEqual(lintSkills([SKILLS]), []);
});

test('the backbone owns setup-factory, which runs factory init and applies the ruleset and secret only on a yes', () => {
  assert.ok(owned().includes('setup-factory'));
  const front = text('setup-factory').match(/^---\n([\s\S]*?)\n---\n/)?.[1] ?? '';
  assert.match(front, /^name: setup-factory$/m);
  const body = text('setup-factory');
  assert.match(body, /`factory init --pack <pack> --agents/);
  assert.match(body, /--tracker markdown` or `--tracker github`/);
  assert.match(body, /Never apply either without asking/);
});
