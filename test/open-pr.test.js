import { test } from 'node:test';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { specLine } from '../src/review.js';
import { shownResults } from './fixtures.js';

// open-pr (spec decision 9): the one way finished work becomes a PR.
const SKILL = new URL('../skills/open-pr/', import.meta.url).pathname;
const text = () => readFileSync(join(SKILL, 'SKILL.md'), 'utf8');
const front = () => text().match(/^---\n([\s\S]*?)\n---\n/)?.[1] ?? '';
const TEMPLATE = readFileSync(new URL('../templates/pull_request_template.md', import.meta.url), 'utf8');

test('the factory owns open-pr, model-invoked by its name', () => {
  assert.match(front(), /^name: open-pr$/m);
  assert.match(front(), /^description: .*PR/m);
  assert.doesNotMatch(front(), /disable-model-invocation/);
});

test('the example holds a byte copy of the release PR template', () => {
  assert.equal(readFileSync(new URL('../example/.github/pull_request_template.md', import.meta.url), 'utf8'), TEMPLATE);
});

test("the example's agent instructions say finish with open-pr instead of listing steps (decision 9, 18)", () => {
  const agents = readFileSync(new URL('../example/AGENTS.md', import.meta.url), 'utf8');
  assert.match(agents, /finish with `open-pr`/i);
  assert.match(agents, /factory\.yaml/);
  assert.doesNotMatch(agents, /^\s*\d+\.\s/m);
  assert.equal(readFileSync(new URL('../example/CLAUDE.md', import.meta.url), 'utf8'), '@AGENTS.md\n');
});

test('open-pr refuses while a skill it uses is shadowed, and stops on a failing doctor, naming the rule (A4)', () => {
  const body = text();
  const shadowed = body.split('\n').find((line) => line.includes('`factory find-shadowed`'));
  for (const skill of ['open-pr', 'babysit', 'implement-and-review']) {
    assert.ok(shadowed.includes(`\`${skill}\``), skill);
  }
  assert.match(shadowed, /close role's skill/);
  assert.match(body, /`factory roles`/);
  assert.match(body, /`factory doctor`/);
  assert.match(body, /names the rule/);
});

test('open-pr requires before-PR results for HEAD and runs the checkpoint through implement-and-review when the branch changed since', () => {
  const body = text();
  assert.match(body, /`factory before-pr show`/);
  assert.match(body, /`implement-and-review` skill/);
  assert.doesNotMatch(body, /step 5 of the `build` skill/);
  assert.match(body, /failed.*stop/is);
});

test("open-pr runs the pack's close role with the batch before writing the body, carrying the results over close's commit", () => {
  const body = text();
  const order = ['Run the close role with the batch', '`factory before-pr carry`', 'Write the body', 'open.js --title'];
  const at = order.map((phrase) => body.indexOf(phrase));
  assert.ok(at.every((i) => i >= 0), JSON.stringify(Object.fromEntries(order.map((p, i) => [p, at[i]]))));
  assert.deepEqual([...at].sort((a, b) => a - b), at);
  assert.match(body, /without a batch, ask the person which tickets the PR closes/i);
});

test("open-pr doesn't rebase or bring the branch up to date with the default branch", () => {
  const commands = [...text().matchAll(/`([^`]+)`/g)].map((m) => m[1]);
  for (const command of commands) assert.doesNotMatch(command, /rebase|git (fetch|pull|merge)|--force|-f\b/, command);
  assert.match(text(), /never rebase/i);
});

test('open-pr ends by starting babysit, and copies close\'s lines without knowing the tracker (ADR 0005)', () => {
  const body = text();
  assert.match(body, /`babysit` skill/);
  assert.ok(body.lastIndexOf('`babysit`') > body.indexOf('open.js'));
  assert.doesNotMatch(body, /pocock|close-batch|Closes #|Status:|resolved|\.scratch/i);
});

// open.js, with git and gh stubbed: no test opens a real PR.

const HEAD = 'a'.repeat(40);
const RESULTS = shownResults({ head: HEAD });

/** Stubbed git and gh. `existing` is the branch's PR that `gh pr view` shows, `{ number, state, url }`; none by default. */
function stubs({ gh = 0, existing = null } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'open-pr-stubs-'));
  const calls = join(dir, 'calls');
  const stub = (name, body) =>
    writeFileSync(
      join(dir, name),
      `#!${process.execPath}
const { appendFileSync, readFileSync } = process.getBuiltinModule('node:fs');
const args = process.argv.slice(2);
const stdin = args.includes('-') ? readFileSync(0, 'utf8') : '';
appendFileSync(${JSON.stringify(calls)}, JSON.stringify({ program: ${JSON.stringify(name)}, args, stdin }) + '\\n');
${body}
`,
      { mode: 0o755 },
    );
  stub('git', `if (args.join(' ') === 'rev-parse HEAD') process.stdout.write('${HEAD}\\n'); else process.exit(1);`);
  stub('gh', `if (args[0] === 'pr' && args[1] === 'view') {
  const pr = ${JSON.stringify(existing)};
  if (!pr) { process.stderr.write('no pull requests found for branch "search"\\n'); process.exit(1); }
  process.stdout.write(JSON.stringify(pr) + '\\n'); process.exit(0);
}
if (${gh}) { process.stderr.write('HTTP 422: no commits between main and the branch\\n'); process.exit(1); }
process.stdout.write('https://example.test/acme/shop/pull/7\\n');`);
  return { dir, calls: () => (existsSync(calls) ? readFileSync(calls, 'utf8').trim().split('\n').map(JSON.parse) : []) };
}

function files({ results = RESULTS, closing = '.tickets/03-filters.md\n.tickets/04-paging.md\n', draft } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'open-pr-'));
  const at = (name, content) => (writeFileSync(join(dir, name), content), join(dir, name));
  const body = draft ?? TEMPLATE.replace(/(## Summary\n\n)<!--[^\n]*-->/, '$1Search gets filters and paging.');
  return { results: at('results.json', results), closing: at('closing.txt', closing), body: at('body.md', body) };
}

/** The gh call that opened the PR. */
const created = (s) => s.calls().find((c) => c.program === 'gh' && c.args[1] === 'create');

const open = (given, binDir, extra = []) =>
  spawnSync(
    process.execPath,
    [join(SKILL, 'open.js'), '--title', 'Search filters and paging', '--body', given.body, '--results', given.results, '--closing', given.closing, ...extra],
    { encoding: 'utf8', env: { ...process.env, PATH: `${binDir}:/usr/bin:/bin` } },
  );

test("it opens the PR with the head commit's results and impact label as evidence, a Spec: line and close's lines, copied (A15, A22)", () => {
  const s = stubs();
  const { status, stdout, stderr } = open(files(), s.dir);

  assert.equal(status, 0, stderr);
  assert.match(stdout, /pull\/7/);
  const gh = created(s);
  assert.deepEqual(gh.args, ['pr', 'create', '--title', 'Search filters and paging', '--body-file', '-']);
  const body = gh.stdin;
  assert.match(body, /## Summary\n\nSearch gets filters and paging\./);
  assert.equal(specLine(body), 'docs/specs/search.md');
  assert.match(body, /## Batch\n\nSpec: docs\/specs\/search\.md\n\n\.tickets\/03-filters\.md\n\.tickets\/04-paging\.md\n/);
  const evidence = body.slice(body.indexOf('## Evidence'), body.indexOf('## Batch'));
  assert.ok(evidence.includes(`commit: ${HEAD}`));
  for (const section of ['Check', 'Environment', 'Standards', 'Spec', 'Experience', 'Security']) assert.ok(evidence.includes(`### ${section}\n`), section);
  assert.match(evidence, /security: pass/);
  assert.match(evidence, /### Impact\n\nimpact: low\n\nA small change to one handler\.\n/);
  assert.doesNotMatch(body, /open-pr fills this in/);
});

test("results recorded before the Environment section say in the evidence that no environment run was recorded", () => {
  const shown = JSON.parse(RESULTS);
  const old = { ...shown, environment: null, text: shown.text.replace(/## Environment\n[\s\S]*?(?=## Standards)/, '') };
  const s = stubs();
  const { status, stderr } = open(files({ results: JSON.stringify(old) }), s.dir);

  assert.equal(status, 0, stderr);
  const body = created(s).stdin;
  const evidence = body.slice(body.indexOf('## Evidence'), body.indexOf('## Batch'));
  assert.match(evidence, /### Environment\n\nNot recorded: these results predate the Environment section\.\n/);
});

test('without a spec, the PR gets no Spec: line, so CI runs the Standards axis only', () => {
  const s = stubs();
  const { status } = open(files({ results: shownResults({ head: HEAD, spec: 'none' }), closing: 'Closes #12\n' }), s.dir);

  assert.equal(status, 0);
  const { stdin } = created(s);
  assert.equal(specLine(stdin), undefined);
  assert.match(stdin, /## Batch\n\nCloses #12\n/);
});

test("without a spec or closing lines, the PR has no Batch section, not the template's placeholder", () => {
  const s = stubs();
  const { status } = open(files({ results: shownResults({ head: HEAD, spec: 'none' }), closing: '' }), s.dir);

  assert.equal(status, 0);
  const { stdin } = created(s);
  assert.doesNotMatch(stdin, /## Batch|open-pr fills this in/);
  assert.match(stdin, /## Evidence\n\nbefore-pr: pass\n[\s\S]*security: pass\n[\s\S]*### Impact\n\nimpact: low\n[\s\S]*Coverage: [^\n]*\.\n$/);
});

test('results for an earlier commit are refused, naming both commits, and no PR opens', () => {
  const s = stubs();
  const earlier = 'b'.repeat(40);
  const { status, stderr } = open(files({ results: shownResults({ head: earlier }) }), s.dir);

  assert.equal(status, 1);
  assert.ok(stderr.includes(earlier) && stderr.includes(HEAD), stderr);
  assert.match(stderr, /run the before-PR checkpoint/);
  assert.equal(s.calls().some((c) => c.program === 'gh'), false);
});

test('failed results are refused, and no PR opens', () => {
  const s = stubs();
  const { status, stderr } = open(files({ results: shownResults({ head: HEAD, verdict: 'fail' }) }), s.dir);

  assert.equal(status, 1);
  assert.match(stderr, /failed/);
  assert.equal(s.calls().some((c) => c.program === 'gh'), false);
});

test('a template without the Evidence and Batch sections gets them appended', () => {
  const s = stubs();
  const { status } = open(files({ draft: '## What\n\nFilters.\n' }), s.dir);

  assert.equal(status, 0);
  const { stdin } = created(s);
  assert.match(stdin, /^## What\n\nFilters\.\n\n## Evidence\n\nbefore-pr: pass\n[\s\S]*## Batch\n\nSpec: /);
});

test("it only reads HEAD from git: it never fetches, rebases or merges the default branch", () => {
  const s = stubs();
  open(files(), s.dir);

  assert.deepEqual(s.calls().filter((c) => c.program === 'git').map((c) => c.args), [['rev-parse', 'HEAD']]);
});

test("where gh can't open the PR, it fails with gh's reason and leaves the body to retry with", () => {
  const s = stubs({ gh: 1 });
  const { status, stderr } = open(files(), s.dir);

  assert.equal(status, 1);
  assert.match(stderr, /HTTP 422/);
  const path = stderr.match(/body is in (\S+)/)?.[1];
  assert.ok(path && readFileSync(path, 'utf8').includes('## Evidence'), stderr);
});

test("on a branch that already has an open PR, it fills that PR's body instead of opening another, keeping its title", () => {
  const s = stubs({ existing: { number: 28, state: 'OPEN', url: 'https://example.test/acme/shop/pull/28' } });
  const given = files();
  const { status, stdout, stderr } = spawnSync(
    process.execPath,
    [join(SKILL, 'open.js'), '--body', given.body, '--results', given.results, '--closing', given.closing],
    { encoding: 'utf8', env: { ...process.env, PATH: `${s.dir}:/usr/bin:/bin` } },
  );

  assert.equal(status, 0, stderr);
  assert.match(stdout, /pull\/28/);
  assert.equal(created(s), undefined);
  const edit = s.calls().find((c) => c.program === 'gh' && c.args[1] === 'edit');
  assert.deepEqual(edit.args, ['pr', 'edit', '28', '--body-file', '-']);
  assert.match(edit.stdin, /## Summary\n\nSearch gets filters and paging\./);
  assert.equal(specLine(edit.stdin), 'docs/specs/search.md');
  assert.ok(edit.stdin.includes(`commit: ${HEAD}`));
});

test("taking over the branch's open PR, --title replaces its title", () => {
  const s = stubs({ existing: { number: 28, state: 'OPEN', url: 'https://example.test/acme/shop/pull/28' } });
  const { status, stderr } = open(files(), s.dir);

  assert.equal(status, 0, stderr);
  const edit = s.calls().find((c) => c.program === 'gh' && c.args[1] === 'edit');
  assert.deepEqual(edit.args, ['pr', 'edit', '28', '--title', 'Search filters and paging', '--body-file', '-']);
});

test("a merged or closed PR on the branch isn't taken over: a new one opens", () => {
  const s = stubs({ existing: { number: 5, state: 'MERGED', url: 'https://example.test/acme/shop/pull/5' } });
  const { status, stderr } = open(files(), s.dir);

  assert.equal(status, 0, stderr);
  assert.ok(created(s));
  assert.ok(!s.calls().some((c) => c.program === 'gh' && c.args[1] === 'edit'));
});
