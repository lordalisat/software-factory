import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { writeDigest } from '../src/digest.js';

// The run digest, written from a run folder of hand-made transcripts and journals.

const ROLES = { 'next-batch': 'batch', implement: 'implement', close: 'close-batch' };

let ids = 0;
/** A tool call and its result, as stream-json events; `error` marks the result as failed. */
const call = (name, input, output = '', { error = false } = {}) => {
  const id = `toolu_${++ids}`;
  return [
    { type: 'assistant', message: { content: [{ type: 'tool_use', id, name, input }] } },
    { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content: output, ...(error ? { is_error: true } : {}) }] } },
  ];
};
const bash = (command, output = '', options) => call('Bash', { command }, output, options);
const edit = (file) => call('Edit', { file_path: file, old_string: 'a', new_string: 'b' }, 'edited');
const skill = (name) => call('Skill', { skill: name }, `Launching skill: ${name}`);
/** An assistant message spending `input` and `output` tokens. */
const spend = (id, input, output) => ({ type: 'assistant', message: { id, content: [{ type: 'text', text: '…' }], usage: { input_tokens: input, output_tokens: output } } });

/** A run folder holding `sessions`, each `{ path: events }`, and `journals`, each `{ batch: entries }`. */
function runFolder(sessions, journals = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'factory-run-'));
  for (const [path, events] of Object.entries(sessions)) {
    mkdirSync(join(dir, path, '..'), { recursive: true });
    writeFileSync(join(dir, `${path}.jsonl`), `${events.map((e) => (typeof e === 'string' ? e : JSON.stringify(e))).join('\n')}\n`);
  }
  for (const [batch, entries] of Object.entries(journals)) {
    writeFileSync(join(dir, batch, 'journal.jsonl'), `${entries.map((e) => JSON.stringify(e)).join('\n')}\n`);
  }
  return dir;
}

const digestOf = (dir) => readFileSync(writeDigest(dir, { roles: ROLES }), 'utf8');

/** The lines of the digest's `## <heading>` section. */
const section = (text, heading) => text.split(`## ${heading}\n`)[1].split('\n## ')[0];

test('a session that ran the same command three times shows up with the command and the count (A24)', () => {
  const dir = runFolder({ '1/build': [...bash('npm test'), ...bash('npm test'), ...bash('ls'), ...bash('npm test')] });
  const repeated = section(digestOf(dir), 'Repeated tool calls');

  assert.match(repeated, /1\/build: Bash `npm test`, 3 times/);
  assert.doesNotMatch(repeated, /`ls`/);
});

test('the same command in two sessions is not a repeat', () => {
  const dir = runFolder({ '1/build': bash('npm test'), '2/build': bash('npm test') });

  assert.match(section(digestOf(dir), 'Repeated tool calls'), /^none$/m);
});

test('a command not found in the container is listed with the session it was in', () => {
  const dir = runFolder({
    '1/build': bash('npm test', 'ok'),
    '2/build': bash('pnpm install', 'Exit code 127\nsh: 1: pnpm: not found', { error: true }),
    'plan/next-batch-1': bash('factory roles', 'bash: factory: command not found', { error: true }),
  });
  const notFound = section(digestOf(dir), 'Commands not found');

  assert.match(notFound, /2\/build: `pnpm install`/);
  assert.match(notFound, /plan\/next-batch-1: `factory roles`/);
  assert.doesNotMatch(notFound, /npm test/);
});

test('a command that failed is listed with its session and the first line of its output', () => {
  const dir = runFolder({ '1/build': bash('npm test', 'Exit code 1\n3 tests failed', { error: true }) });
  const text = digestOf(dir);

  assert.match(section(text, 'Commands that failed'), /1\/build: `npm test`: Exit code 1/);
  assert.match(section(text, 'Commands not found'), /^none$/m);
});

test('editing one file, running and failing three times over is an edit-run-fail loop on that file', () => {
  const fail = () => bash('npm test', 'Exit code 1', { error: true });
  const dir = runFolder({
    '1/build': [
      ...edit('src/cart.js'), ...fail(),
      ...edit('src/cart.js'), ...edit('src/totals.js'), ...fail(),
      ...edit('src/cart.js'), ...fail(),
      ...edit('src/totals.js'), ...bash('npm test', 'ok'),
    ],
  });
  const loops = section(digestOf(dir), 'Edit-run-fail loops');

  assert.match(loops, /1\/build: src\/cart\.js, 3 times/);
  assert.doesNotMatch(loops, /totals/, 'twice is a red-green cycle, not a loop');
});

test('a run that passes in between ends the loop', () => {
  const fail = () => bash('npm test', 'Exit code 1', { error: true });
  const dir = runFolder({
    '1/build': [...edit('a.js'), ...fail(), ...edit('a.js'), ...fail(), ...edit('a.js'), ...bash('npm test', 'ok'), ...edit('a.js'), ...fail()],
  });

  assert.match(section(digestOf(dir), 'Edit-run-fail loops'), /^none$/m);
});

test('time and tokens are counted per stage: the skill the session last invoked', () => {
  const at = (minutes) => `2026-12-01T10:${String(minutes).padStart(2, '0')}:00.000Z`;
  const dir = runFolder(
    {
      '1/build': [
        spend('m1', 100, 10),
        ...skill('build'),
        spend('m2', 1000, 50),
        spend('m2', 1000, 50), // one message, streamed as two events: counted once
        ...skill('implement'),
        spend('m3', 5000, 400),
        'not an event',
      ],
      'plan/next-batch-1': [spend('p1', 300, 30), { type: 'result', duration_ms: 90000 }],
    },
    {
      1: [
        { at: at(0), event: 'queued' },
        { at: at(1), event: 'started', stage: 'building' },
        { at: at(2), event: 'stage', stage: 'build' },
        { at: at(5), event: 'stage', stage: 'implement' },
        { at: at(25), event: 'done', stage: 'done' },
      ],
    },
  );
  const table = section(digestOf(dir), 'Time and tokens per stage');

  assert.match(table, /\| 1\/build \| building \| 1m 0s \| 100 \| 10 \|/);
  assert.match(table, /\| 1\/build \| build \| 3m 0s \| 1000 \| 50 \|/);
  assert.match(table, /\| 1\/build \| implement \| 20m 0s \| 5000 \| 400 \|/);
  assert.match(table, /\| plan\/next-batch-1 \| planning \| 1m 30s \| 300 \| 30 \|/);
});

test('each session lists the skills it invoked against those it was expected to', () => {
  const dir = runFolder({
    '1/build': [...skill('build'), ...skill('spec-review'), ...skill('implement'), ...skill('code-review'), ...skill('implement'), ...skill('grill-me'), ...skill('open-pr')],
    'plan/next-batch-1': skill('batch'),
  });
  const skills = section(digestOf(dir), 'Skills');

  assert.match(skills, /1\/build: invoked build, spec-review, implement, code-review, grill-me, open-pr; expected but not invoked: implement-and-review, security-review, close-batch; not expected: grill-me/);
  assert.match(skills, /plan\/next-batch-1: invoked batch\n/);
});

test('the digest is written to the run folder, and the checkouts in it are not read', () => {
  const dir = runFolder({ '1/build': bash('ls'), '1/code/node_modules/x/trace': bash('ls') });
  const path = writeDigest(dir, { roles: ROLES });

  assert.equal(path, join(dir, 'digest.md'));
  assert.doesNotMatch(readFileSync(path, 'utf8'), /1\/code/);
});
