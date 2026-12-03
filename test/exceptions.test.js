import { test } from 'node:test';
import assert from 'node:assert/strict';
import { doctor as runDoctor } from '../src/doctor.js';
import { home, project, validManifest, ruleResult } from './fixtures.js';

const withExceptions = (...lines) => `${validManifest}exceptions:\n${lines.join('\n')}\n`;
const excusingRunContract = withExceptions('  - rule: run contract', '    reason: the client owns the scripts');

test('an exception without a reason fails the doctor', () => {
  const result = ruleResult(project(withExceptions('  - rule: run contract')), 'manifest schema');

  assert.equal(result.status, 'fail');
  assert.deepEqual(
    result.problems.map((p) => p.message),
    ['exceptions[0].reason is missing'],
  );
});

test('an exception with an empty reason fails the doctor', () => {
  const result = ruleResult(project(withExceptions('  - rule: run contract', '    reason: " "')), 'manifest schema');

  assert.deepEqual(
    result.problems.map((p) => p.message),
    ['exceptions[0].reason is empty'],
  );
});

test('a rule listed as an exception reports as excused, not as passed, with its reason', () => {
  const result = ruleResult(project(excusingRunContract, { seed: null }), 'run contract');

  assert.deepEqual(result, { rule: 'run contract', status: 'excused', reason: 'the client owns the scripts', problems: [] });
});

test('an exception naming no rule a project can be excused from fails', () => {
  const result = ruleResult(
    project(withExceptions('  - rule: accepted exceptions', '    reason: no')),
    'accepted exceptions',
  );

  assert.equal(result.status, 'fail');
  assert.deepEqual(result.problems[0], {
    key: 'exceptions[0].rule',
    message: 'exceptions[0].rule is accepted exceptions, not a rule a project can be excused from',
    fix: 'set exceptions[0].rule in factory.yaml to one of run contract, skills lock, installed skills, skills mirror, pack roles, pack setup, CI workflow, agent files, or remove the exception',
  });
});

/**
 * A project with `head` as its manifest, and a fake git whose origin/main holds `base` as the manifest
 * (no manifest when `base` is null).
 */
function repo(base, head) {
  const dir = project(head);
  const git = (args) => {
    const key = args.join(' ');
    if (key === 'rev-parse --verify --quiet refs/remotes/origin/main') return 'b'.repeat(40);
    if (key === 'show refs/remotes/origin/main:./factory.yaml' && base !== null) return base;
    throw new Error(`git ${key} failed`);
  };
  return { dir, git };
}
const doctorIn = ({ dir, git }) => runDoctor(dir, { home: home(), git });
const exceptionsIn = (r) => doctorIn(r).find((x) => x.rule === 'accepted exceptions');

test('adding an exception compared with the default branch fails the doctor (A14)', () => {
  const result = exceptionsIn(repo(validManifest, excusingRunContract));

  assert.equal(result.status, 'fail');
  assert.deepEqual(result.problems, [
    {
      key: 'exceptions[0]',
      message: "exceptions[0] excuses run contract, which origin/main doesn't; the list can only shrink",
      fix: 'remove exceptions[0] from factory.yaml and make the project pass run contract',
    },
  ]);
});

test('removing an exception compared with the default branch passes (A14)', () => {
  const results = doctorIn(repo(excusingRunContract, validManifest));

  assert.ok(results.every((r) => r.status === 'pass'));
});

test('keeping an exception the default branch has passes', () => {
  const result = exceptionsIn(repo(excusingRunContract, excusingRunContract));

  assert.equal(result.status, 'pass');
});

test("a default branch with broken YAML excuses nothing", () => {
  const result = exceptionsIn(repo('exceptions: [unclosed\n', excusingRunContract));

  assert.equal(result.status, 'fail');
  assert.match(result.problems[0].message, /origin\/main doesn't; the list can only shrink/);
});

test("a default branch without a manifest, as when adopting the factory, takes the PR's exceptions as the starting list", () => {
  const result = exceptionsIn(repo(null, excusingRunContract));

  assert.equal(result.status, 'pass');
});

test('outside a git repo there is no default branch to compare with, so the exceptions pass', () => {
  assert.equal(ruleResult(project(excusingRunContract), 'accepted exceptions').status, 'pass');
});

test("an exception without a reason doesn't excuse its rule", () => {
  const result = ruleResult(project(withExceptions('  - rule: run contract'), { seed: null }), 'run contract');

  assert.equal(result.status, 'fail');
});
