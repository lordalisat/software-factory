import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforePr } from '../src/before-pr.js';
import { home, project, repo, validManifest } from './fixtures.js';

const bin = fileURLToPath(new URL('../bin/factory.js', import.meta.url));
const factory = (dir, ...args) => spawnSync(process.execPath, [bin, ...args], { cwd: dir, encoding: 'utf8', env: { ...process.env, HOME: home() } });

// factory roles: the skill filling each of the factory's roles, from the pinned release's pack template (ADR 0005).

test("factory roles prints the skill the project's pack names for each role", () => {
  const { status, stdout } = factory(project(), 'roles');

  assert.equal(stdout, 'next-batch: batch\nimplement: implement\nclose: close-batch\n');
  assert.equal(status, 0);
});

test('factory roles without a valid manifest says so, and exits 1', () => {
  for (const manifest of [null, validManifest.replace('pack: pocock', 'pack: nope')]) {
    const { status, stderr } = factory(project(manifest), 'roles');

    assert.match(stderr, /factory\.yaml/);
    assert.match(stderr, /factory doctor/);
    assert.equal(status, 1);
  }
});

// factory before-pr: the before-PR checkpoint's results, recorded against the commit they ran on (spec decisions 8, 9).

const results = (verdict = 'pass', headings = ['Check', 'Environment', 'Standards', 'Spec', 'Experience', 'Security']) =>
  `before-pr: ${verdict}\nspec: specs/login.md\n\n${headings.map((h) => `## ${h}\n\n${h} found nothing.\n`).join('\n')}\n## Impact\n\nimpact: low\n`;

/** Run `factory before-pr <args>` against `r`; `<file>` in args is a results file holding `text`. */
function run(r, args, text) {
  const file = join(mkdtempSync(join(tmpdir(), 'factory-results-')), 'results.md');
  if (text !== undefined) writeFileSync(file, text);
  let out = '';
  let err = '';
  const status = beforePr(
    args.map((a) => (a === '<file>' ? file : a)),
    { cwd: r.top, git: r.git, out: (s) => (out += s), err: (s) => (err += s) },
  );
  return { status, out, err };
}

test('recorded results are shown for the commit they ran on', () => {
  const r = repo([['c2', ['src/app.js']], ['c1', []]]);

  const recorded = run(r, ['record', '<file>'], results());
  assert.equal(recorded.status, 0, recorded.err);
  assert.match(recorded.out, /before-pr: pass recorded for c2, impact low/);

  const shown = run(r, ['show']);
  assert.equal(shown.status, 0);
  const reviews = results().slice(0, results().indexOf('## Impact'));
  assert.ok(shown.out.startsWith(reviews.replace('before-pr: pass\n', 'before-pr: pass\ncommit: c2\n')), shown.out);
  assert.match(shown.out, /\n## Impact\n\nimpact: low\n/);
});

test("the results live in the repo's .factory folder, which ignores itself", () => {
  const r = repo([['c2', ['src/app.js']]]);
  run(r, ['record', '<file>'], results());

  assert.ok(existsSync(join(r.top, '.factory', 'before-pr', 'c2.md')));
  assert.equal(readFileSync(join(r.top, '.factory', '.gitignore'), 'utf8'), '*\n');
});

test('a commit after the checkpoint leaves HEAD without results, naming the commit that has them', () => {
  const before = repo([['c2', ['src/app.js']]]);
  run(before, ['record', '<file>'], results());
  const after = repo([['c3', ['src/more.js']], ['c2', ['src/app.js']]], { top: before.top });

  const { status, err } = run(after, ['show']);

  assert.equal(status, 1);
  assert.match(err, /no before-PR results for HEAD c3/);
  assert.match(err, /c2/);
});

test('failing results are recorded, and show exits 1 on them', () => {
  const r = repo([['c2', ['src/app.js']]]);

  assert.equal(run(r, ['record', '<file>'], results('fail')).status, 0);
  const { status, out, err } = run(r, ['show']);

  assert.equal(status, 1);
  assert.match(out, /^before-pr: fail\n/);
  assert.match(err, /failed/);
});

test("results aren't recorded or shown over uncommitted changes, since they didn't run on a commit", () => {
  const r = repo([['c2', ['src/app.js']]], { dirty: true });

  const recorded = run(r, ['record', '<file>'], results());
  assert.equal(recorded.status, 1);
  assert.match(recorded.err, /uncommitted/);
  assert.equal(run(r, ['show']).status, 1);
});

test("results missing a review, the verdict or the spec line aren't recorded, naming what's missing", () => {
  const r = repo([['c2', ['src/app.js']]]);
  const cases = [
    [results('pass', ['Check', 'Environment', 'Standards', 'Spec', 'Security']), /## Experience/],
    [results('pass', ['Check', 'Standards', 'Spec', 'Experience', 'Security']), /## Environment/],
    [results('maybe'), /before-pr: pass \| fail/],
    [results().replace('spec: specs/login.md\n', ''), /spec:/],
  ];
  for (const [text, missing] of cases) {
    const { status, err } = run(r, ['record', '<file>'], text);
    assert.equal(status, 1);
    assert.match(err, missing);
  }
  assert.equal(run(r, ['show']).status, 1);
});

test('show --json hands on the parsed results: commit, verdict, spec, impact and the text, for open.js', () => {
  const r = repo([['c2', ['src/app.js']]]);
  run(r, ['record', '<file>'], results());

  const { status, out } = run(r, ['show', '--json']);
  assert.equal(status, 0);
  const shown = JSON.parse(out);
  assert.deepEqual(
    { ...shown, text: undefined },
    { verdict: 'pass', commit: 'c2', spec: 'specs/login.md', impact: 'low', environment: 'Environment found nothing.', passed: true, text: undefined },
  );
  assert.equal(shown.text, run(r, ['show']).out);
});

test('results recorded before the Environment section existed are still shown, with no environment', () => {
  const r = repo([['c2', ['src/app.js']]]);
  const old = results('pass', ['Check', 'Standards', 'Spec', 'Experience', 'Security']).replace('before-pr: pass\n', 'before-pr: pass\ncommit: c2\n');
  mkdirSync(join(r.top, '.factory', 'before-pr'), { recursive: true });
  writeFileSync(join(r.top, '.factory', 'before-pr', 'c2.md'), old);

  const { status, out } = run(r, ['show', '--json']);
  assert.equal(status, 0);
  assert.equal(JSON.parse(out).environment, null);
  assert.equal(JSON.parse(out).text, old);
});

test('show --json gives no spec for "spec: none", and still exits 1 on failing results', () => {
  const r = repo([['c2', ['src/app.js']]]);
  run(r, ['record', '<file>'], results('fail').replace('spec: specs/login.md', 'spec: none'));

  const { status, out } = run(r, ['show', '--json']);
  assert.equal(status, 1);
  assert.equal(JSON.parse(out).spec, null);
  assert.equal(JSON.parse(out).passed, false);
});

test("a spec line that isn't one path isn't recorded, since the PR's Spec: line couldn't carry it", () => {
  const r = repo([['c2', ['src/app.js']]]);
  const { status, err } = run(r, ['record', '<file>'], results().replace('spec: specs/login.md', 'spec: specs/my login.md'));

  assert.equal(status, 1);
  assert.match(err, /one path without spaces/);
});

test("close's commit carries the passing results to HEAD, naming what it changed", () => {
  const before = repo([['c2', ['src/app.js']]]);
  run(before, ['record', '<file>'], results());
  const closed = repo([['c3', ['tickets/03.md', 'tickets/04.md']], ['c2', ['src/app.js']]], { top: before.top });

  const carried = run(closed, ['carry', 'tickets/03.md', 'tickets/04.md']);
  assert.equal(carried.status, 0, carried.err);

  const { status, out } = run(closed, ['show']);
  assert.equal(status, 0);
  assert.match(out, /^before-pr: pass\ncommit: c3\ncarried from c2, close changed tickets\/03\.md, tickets\/04\.md\nspec: specs\/login\.md\n/);
});

test('results carry only over the files close changed', () => {
  const before = repo([['c2', ['src/app.js']]]);
  run(before, ['record', '<file>'], results());
  const closed = repo([['c3', ['tickets/03.md', 'src/app.js']], ['c2', ['src/app.js']]], { top: before.top });

  const { status, err } = run(closed, ['carry', 'tickets/03.md']);

  assert.equal(status, 1);
  assert.match(err, /src\/app\.js/);
  assert.equal(run(closed, ['show']).status, 1);
});

test("failing results don't carry", () => {
  const before = repo([['c2', ['src/app.js']]]);
  run(before, ['record', '<file>'], results('fail'));
  const closed = repo([['c3', ['tickets/03.md']], ['c2', ['src/app.js']]], { top: before.top });

  assert.equal(run(closed, ['carry', 'tickets/03.md']).status, 1);
});

test('factory before-pr without a subcommand prints its usage and exits 2', () => {
  const { status, stderr } = factory(project(), 'before-pr');

  assert.match(stderr, /factory before-pr record <results-file>/);
  assert.equal(status, 2);
});

// The implement role's questions (decision 26)

const implementAndReview = () => readFileSync(fileURLToPath(new URL('../skills/implement-and-review/SKILL.md', import.meta.url)), 'utf8');

test("implement-and-review puts the implement role's questions to the person, and in a run ends with the question instead", () => {
  const skill = implementAndReview();

  assert.match(skill, /When it asks a question, put it to the person as asked, and give it their answer\./);
  assert.match(skill, /no one at the keyboard.*`factory run`.*last line `question: `.*`factory answer`/s);
});

test("a failed checkpoint's fixes go back through the implement role", () => {
  const skill = implementAndReview();

  assert.match(skill, /\*\*On fail\*\*: run the implement role with the spec's path and the findings to fix/);
  assert.doesNotMatch(skill, /\*\*On fail\*\*: fix every failure/);
});

test('the checkpoint runs a changed build environment and records its output under ## Environment, failing on a failure', () => {
  const skill = implementAndReview();
  const step = skill.slice(skill.indexOf('**The environment run**'), skill.indexOf('3. **The reviews**'));

  for (const touched of ['`.devcontainer/`', 'Dockerfile', 'compose file', '`.github/workflows/`', 'run contract']) assert.ok(step.includes(touched), touched);
  for (const run of ['npx @devcontainers/cli@0.72.0 build', 'docker build', '`run.serve-stop`', 'CI run']) assert.ok(step.includes(run), run);
  assert.match(step, /tail/);
  assert.match(step, /nothing to run/);
  assert.match(skill, /## Check\n *<pass, or the check's failures>\n\n *## Environment\n/);
  assert.match(skill, /\*\*pass\*\* only when the check and the environment run passed/);
});
