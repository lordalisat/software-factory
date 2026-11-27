import { test } from 'node:test';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { lintSkills } from '../src/lint.js';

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
