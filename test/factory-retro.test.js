import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { retro } from '../src/retro.js';

// `factory retro <run>`, on a run folder made by hand, with gh and the agent faked: what it hands the retro override.

const RESULTS = (commit, { verdict = 'fail', findings = [], impact = 'medium' } = {}) => `before-pr: ${verdict}
commit: ${commit}
spec: docs/spec.md

## Check

passed

## Environment

nothing to run: the diff touches no build environment

## Standards

${findings.map((f) => `- ${f}`).join('\n') || 'none'}

## Spec

none

## Experience

none

## Security

none

## Impact

impact: ${impact}
touches the migrations folder
`;

/**
 * A project whose run `run` holds `batches`, each `{ place, state, journal, results: { commit: text } }`.
 * Returns its folder.
 */
function project(batches, run = '2026-12-01T10-00-00') {
  const top = mkdtempSync(join(tmpdir(), 'factory-retro-'));
  writeFileSync(join(top, 'factory.yaml'), 'pack: pocock\n');
  const runDir = join(top, '.factory', 'runs', run);
  for (const { place, state, journal = [], results = {} } of batches) {
    const dir = join(runDir, `${place}`);
    mkdirSync(join(dir, 'code', '.factory', 'before-pr'), { recursive: true });
    const findings = Object.fromEntries(Object.keys(results).map((commit) => [commit, { verdict: 'fail', file: `code/.factory/before-pr/${commit}.md` }]));
    writeFileSync(join(dir, 'state.json'), JSON.stringify({ place, spec: 'docs/spec.md', items: [`issue ${place}`], cycle: journal.filter((e) => e.event === 'cycle').length, findings, ...state }));
    writeFileSync(join(dir, 'journal.jsonl'), journal.map((e) => JSON.stringify({ at: '2026-12-01T10:00:00.000Z', ...e })).join('\n') + '\n');
    for (const [commit, text] of Object.entries(results)) writeFileSync(join(dir, 'code', '.factory', 'before-pr', `${commit}.md`), text);
    writeFileSync(join(dir, 'build.jsonl'), '');
  }
  writeFileSync(join(runDir, 'plan.json'), '{}');
  return top;
}

/** `factory retro` in `top` with `args`; `gh` answers each API path from `api`. Returns what it gave the agent. */
function runRetro(top, args = ['2026-12-01T10-00-00'], { api = {}, env = {}, run = args[0] } = {}) {
  const calls = { gh: [], agent: [] };
  const out = [];
  const err = [];
  const code = retro([...args, '--agent', 'claude-code'], {
    cwd: top,
    env,
    out: (s) => out.push(s),
    err: (s) => err.push(s),
    git: (a) => (a[0] === 'rev-parse' ? `${top}\n` : ''),
    gh: (a) => {
      calls.gh.push(a);
      const path = a.find((x) => x.startsWith('repos/'))?.replace(/\?.*$/, '');
      if (!(path in api)) throw new Error(`no fake for ${a.join(' ')}`);
      return JSON.stringify(api[path]);
    },
    headless: (agent, prompt, options) => {
      calls.agent.push({ agent, prompt, options });
      return { status: 0 };
    },
  });
  const material = readFileSync(join(top, '.factory', 'runs', run, 'retro.md'), 'utf8');
  return { code, calls, material, out: out.join(''), err: err.join('') };
}

const section = (text, heading) => text.split(`## ${heading}\n`)[1]?.split(/\n## (?!#)/)[0] ?? '';

const PR = 'https://github.com/acme/shop/pull/7';
const prApi = ({ comments = [], reviews = [], inline = [], commits = [] } = {}) => ({
  'repos/acme/shop/issues/7/comments': comments,
  'repos/acme/shop/pulls/7/reviews': reviews,
  'repos/acme/shop/pulls/7/comments': inline,
  'repos/acme/shop/pulls/7/commits': commits,
});

test('a finding a person or external tool raised on the PR, which the reviews missed, is a lead for the backbone (A25)', () => {
  const top = project([{ place: 1, state: { stage: 'done', pr: PR }, results: { abc123: RESULTS('abc123', { verdict: 'pass' }) } }]);
  const { code, material, calls } = runRetro(top, undefined, {
    api: prApi({
      comments: [
        { user: { login: 'github-actions[bot]', type: 'Bot' }, body: '## code-review review (advisory)\n\nNo findings.' },
        { user: { login: 'coderabbitai[bot]', type: 'Bot' }, body: 'The new endpoint has no rate limit.' },
      ],
      inline: [{ user: { login: 'alice', type: 'User' }, body: 'This query runs once per row: N+1.', path: 'src/orders.js', line: 12 }],
      commits: [{ sha: 'abc1234567', commit: { message: 'feat: orders\n\nbody' } }],
    }),
  });

  assert.equal(code, 0);
  const leads = section(material, 'Leads');
  assert.match(leads, /alice \(a person\).*N\+1/s);
  assert.match(leads, /coderabbitai\[bot\] \(an external tool\).*rate limit/s);
  assert.match(leads, /part: backbone/);
  assert.doesNotMatch(leads, /No findings/);
  // The review agent's comment is in the material, as a review, not a lead.
  assert.match(section(material, 'Batch 1'), /github-actions\[bot\] \(a review agent\)/);
  assert.match(section(material, 'Batch 1'), /abc1234 feat: orders/);
  assert.equal(calls.agent.length, 1);
});

test('a before-PR finding that recurs in two batches is proposed as a lint rule or standard for the project', () => {
  const top = project([
    { place: 1, state: { stage: 'done' }, journal: [{ event: 'cycle', commit: 'aaa111' }], results: { aaa111: RESULTS('aaa111', { findings: ['`src/a.js:3` uses `any` instead of a type'] }) } },
    { place: 2, state: { stage: 'done' }, journal: [{ event: 'cycle', commit: 'bbb222' }], results: { bbb222: RESULTS('bbb222', { findings: ['`src/b.js:9` uses `any` instead of a type.', 'a lone finding'] }) } },
  ]);
  const leads = section(runRetro(top).material, 'Leads');

  assert.match(leads, /batches 1, 2.*uses `any` instead of a type/s);
  assert.match(leads, /part: project.*lint rule or a coding standard/s);
  assert.doesNotMatch(leads, /a lone finding/);
});

test('a question the person answered during the run is a lead for the pack', () => {
  const top = project([
    {
      place: 2,
      state: { stage: 'done', answers: 1 },
      journal: [
        { event: 'blocked', stage: 'blocked', question: 'Should a deleted order keep its invoice?' },
        { event: 'answered', answer: 'Yes, invoices are kept for seven years.' },
      ],
    },
  ]);
  const { material } = runRetro(top);
  const leads = section(material, 'Leads');

  assert.match(leads, /batch 2 asked: Should a deleted order keep its invoice\?/);
  assert.match(leads, /answered: Yes, invoices are kept for seven years\./);
  assert.match(leads, /part: pack \(pocock\)/);
  assert.match(section(material, 'Batch 2'), /Should a deleted order keep its invoice\?/);
});

test('the material carries the digest, the before-PR findings per cycle and the impact labels', () => {
  const top = project([
    {
      place: 1,
      state: { stage: 'done' },
      journal: [{ event: 'cycle', commit: 'aaa111' }, { event: 'cycle', commit: 'bbb222' }],
      results: { aaa111: RESULTS('aaa111', { findings: ['first cycle finding'] }), bbb222: RESULTS('bbb222', { verdict: 'pass', impact: 'high' }) },
    },
  ]);
  const { material } = runRetro(top);
  const batch = section(material, 'Batch 1');

  assert.match(section(material, 'The digest'), /Repeated tool calls/);
  assert.match(batch, /cycle 1, aaa111: fail[\s\S]*first cycle finding[\s\S]*cycle 2, bbb222: pass/);
  assert.match(batch, /impact: high/);
});

test('the retro override gets the material, and routes and files each finding as retro does (A9)', () => {
  const top = project([{ place: 1, state: { stage: 'done' } }]);
  const { calls, out } = runRetro(top);
  const [{ agent, prompt, options }] = calls.agent;

  assert.equal(agent, 'claude-code');
  assert.match(prompt, /retro skill/);
  assert.match(prompt, new RegExp(join('.factory', 'runs', '2026-12-01T10-00-00', 'retro.md').replaceAll('.', '\\.')));
  assert.match(prompt, /recur/);
  assert.match(prompt, /dismissed/);
  assert.match(prompt, /spec should have answered/);
  assert.match(prompt, /without asking/);
  assert.equal(options.runsApp, true); // it writes finding files and runs finding.js
  assert.match(out, /retro\.md/);
});

test('without a run name it retros the latest run; an unknown run fails naming the runs folder', () => {
  const top = project([{ place: 1, state: { stage: 'done' } }], '2026-12-01T09-00-00');
  mkdirSync(join(top, '.factory', 'runs', '2026-12-01T11-00-00', '1'), { recursive: true });
  writeFileSync(join(top, '.factory', 'runs', '2026-12-01T11-00-00', '1', 'state.json'), JSON.stringify({ place: 1, items: [], findings: {}, stage: 'done' }));
  writeFileSync(join(top, '.factory', 'runs', '2026-12-01T11-00-00', 'plan.json'), '{}');

  const latest = runRetro(top, [], { run: '2026-12-01T11-00-00' });
  assert.equal(latest.code, 0);
  assert.match(latest.calls.agent[0].prompt, /2026-12-01T11-00-00/);

  const err = [];
  const code = retro(['nope', '--agent', 'claude-code'], { cwd: top, env: {}, out: () => {}, err: (s) => err.push(s), git: () => `${top}\n`, headless: () => ({ status: 0 }) });
  assert.equal(code, 1);
  assert.match(err.join(''), /no run nope/);
});

test('when gh can\'t read the PR, the material says so and the retro still runs', () => {
  const top = project([{ place: 1, state: { stage: 'done', pr: PR } }]);
  const { code, material } = runRetro(top);

  assert.equal(code, 0);
  assert.match(section(material, 'Batch 1'), /couldn't read the PR/);
});
