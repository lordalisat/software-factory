import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforePr } from '../src/before-pr.js';
import { repo, validManifest } from './fixtures.js';

// The impact label (spec decision 28): the before-PR checkpoint labels each PR low, medium or high, with its reason.
// The agent judges it under `## Impact`; `factory before-pr record` weighs the diff's size and paths, and the
// coverage of its changed lines where the run contract has `coverage`, and records the label with the results.

const REVIEWS = ['Check', 'Environment', 'Standards', 'Spec', 'Experience', 'Security'].map((h) => `## ${h}\n\nNothing found.\n`).join('\n');
const results = (impact = 'impact: low\n\nA small change to one handler.\n') =>
  `before-pr: pass\nspec: specs/login.md\n\n${REVIEWS}${impact === null ? '' : `\n## Impact\n\n${impact}`}`;

/** A diff as `git diff --unified=0` prints it, adding `lines` lines at line 1 of each path. */
const diffOf = (paths, lines = 1) =>
  paths
    .map((path) => `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n@@ -0,0 +1,${lines} @@\n${'+x\n'.repeat(lines)}`)
    .join('');

/** A repo at HEAD c2 whose branch diff is `diff`, with factory.yaml holding `manifest` and each of `files` written. */
function setUp(diff, { manifest = validManifest, files = {} } = {}) {
  const top = mkdtempSync(join(tmpdir(), 'factory-repo-'));
  writeFileSync(join(top, 'factory.yaml'), manifest);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(top, path, '..'), { recursive: true });
    writeFileSync(join(top, path), text);
  }
  return repo([['c2', ['src/app.js']]], { top, diff });
}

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

/** Record `text` on `r` and return HEAD's results as `show --json` hands them on. */
function recorded(r, text = results()) {
  const { status, err } = run(r, ['record', '<file>'], text);
  assert.equal(status, 0, err);
  return JSON.parse(run(r, ['show', '--json']).out);
}

/** The `## Impact` section of shown results. */
const impactSection = (shown) => shown.text.slice(shown.text.indexOf('## Impact'));

test('results without an impact label are refused, naming what they need', () => {
  const r = setUp(diffOf(['src/app.js']));
  for (const text of [results(null), results('Looks small.\n'), results('impact: tiny\n')]) {
    const { status, err } = run(r, ['record', '<file>'], text);
    assert.equal(status, 1);
    assert.match(err, /## Impact/);
    assert.match(err, /impact: low \| medium \| high/);
  }
});

test("the label is recorded with the results for the commit it ran on, with the agent's reason, and handed on", () => {
  const shown = recorded(setUp(diffOf(['src/app.js'], 3)));

  assert.equal(shown.commit, 'c2');
  assert.equal(shown.impact, 'low');
  assert.match(impactSection(shown), /^## Impact\n\nimpact: low\n\nA small change to one handler\.\n/);
  assert.match(impactSection(shown), /3 lines changed in 1 file/);
});

test('a change to CI or a migration is never labelled low, and the reason says why it was raised', () => {
  for (const [path, why] of [
    ['.github/workflows/ci.yml', /CI/],
    ['db/migrations/0042_add_users.sql', /migration/],
    ['src/auth/session.js', /auth/],
    ['factory.yaml', /manifest/],
  ]) {
    const shown = recorded(setUp(diffOf(['src/app.js', path])));

    assert.equal(shown.impact, 'medium', path);
    assert.match(impactSection(shown), /^## Impact\n\nimpact: medium\n/);
    assert.match(impactSection(shown), new RegExp(`raised from low[^\\n]*${path.replace(/\./g, '\\.')}`, 'i'), path);
    assert.match(impactSection(shown), why, path);
  }
});

test("the agent's higher label stands", () => {
  const shown = recorded(setUp(diffOf(['.github/workflows/ci.yml'])), results('impact: high\n\nIt changes how releases are cut.\n'));

  assert.equal(shown.impact, 'high');
  assert.doesNotMatch(impactSection(shown), /raised/i);
});

test('a large diff is never labelled low', () => {
  const shown = recorded(setUp(diffOf(['src/a.js', 'src/b.js'], 300)));

  assert.equal(shown.impact, 'medium');
  assert.match(impactSection(shown), /600 lines changed in 2 files/);
});

test("without a coverage role, the reason says coverage wasn't known", () => {
  const shown = recorded(setUp(diffOf(['src/app.js'])));

  assert.match(impactSection(shown), /coverage: not known; the run contract has no `coverage` role/i);
});

const withCoverage = `${validManifest.replace('agents:', '  coverage: { command: ./coverage, report: reports/lcov.info }\nagents:')}`;

test("with a coverage role, the reason gives the coverage of the changed lines, from the report", () => {
  // src/app.js lines 1-4 changed: 1-3 covered, 4 not; src/new.js isn't in the report (not coverable).
  const lcov = 'TN:\nSF:/abs/project/src/app.js\nDA:1,2\nDA:2,1\nDA:3,5\nDA:4,0\nDA:9,0\nend_of_record\n';
  const shown = recorded(setUp(diffOf(['src/app.js'], 4) + diffOf(['README.md']), { manifest: withCoverage, files: { 'reports/lcov.info': lcov } }));

  assert.equal(shown.impact, 'low');
  assert.match(impactSection(shown), /coverage: 3 of 4 changed lines covered \(75%\), from reports\/lcov\.info/i);
});

test('a Cobertura report works too, and poorly covered changed lines are never low', () => {
  const xml = `<?xml version="1.0"?>\n<coverage><packages><package><classes>
<class name="app" filename="src/app.js"><lines><line number="1" hits="0"/><line number="2" hits="0"/><line number="3" hits="4"/></lines></class>
</classes></package></packages></coverage>\n`;
  const manifest = withCoverage.replace('reports/lcov.info', 'coverage.xml');
  const shown = recorded(setUp(diffOf(['src/app.js'], 3), { manifest, files: { 'coverage.xml': xml } }));

  assert.equal(shown.impact, 'medium');
  assert.match(impactSection(shown), /coverage: 1 of 3 changed lines covered \(33%\)/i);
  assert.match(impactSection(shown), /raised from low[^\n]*covered/i);
});

test("with a coverage role but no report, the reason says coverage wasn't known and how to know it", () => {
  const shown = recorded(setUp(diffOf(['src/app.js']), { manifest: withCoverage }));

  assert.match(impactSection(shown), /coverage: not known; reports\/lcov\.info isn't there: run \.\/coverage before recording/i);
});
