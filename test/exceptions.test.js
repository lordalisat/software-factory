import { test } from 'node:test';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { doctor } from '../src/doctor.js';
import { project, validManifest, ruleResult } from './fixtures.js';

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
    fix: 'set exceptions[0].rule in factory.yaml to one of run contract, skills lock, installed skills, pack roles, pack setup, or remove the exception',
  });
});

/** A git repo whose origin/main holds `base` as the manifest, with `head` in the working tree. */
function repo(base, head) {
  const dir = project(base);
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { stdio: 'ignore' });
  git('init', '-q', '-b', 'main');
  git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty', '-m', 'base');
  git('add', '-A');
  git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'base');
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  writeFileSync(join(dir, 'factory.yaml'), head);
  return dir;
}

test('adding an exception compared with the default branch fails the doctor (A14)', () => {
  const result = ruleResult(repo(validManifest, excusingRunContract), 'accepted exceptions');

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
  const results = doctor(repo(excusingRunContract, validManifest));

  assert.ok(results.every((r) => r.status === 'pass'));
});

test('keeping an exception the default branch has passes', () => {
  const result = ruleResult(repo(excusingRunContract, excusingRunContract), 'accepted exceptions');

  assert.equal(result.status, 'pass');
});
