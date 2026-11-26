import { test } from 'node:test';
import assert from 'node:assert/strict';
import { project, ruleResult } from './fixtures.js';

const criteriaResult = (dir) => ruleResult(dir, 'acceptance criteria');

test('an active spec for which criteria prints nothing fails, naming the spec', () => {
  const dir = project(undefined, {
    'scripts/active': 'echo .scratch/billing/spec.md; echo .scratch/empty/spec.md',
    'scripts/criteria': 'case "$1" in *empty*) ;; *) echo A1;; esac',
  });

  const result = criteriaResult(dir);

  assert.equal(result.status, 'fail');
  assert.deepEqual(result.problems, [
    {
      key: 'pack.criteria',
      message: '.scratch/empty/spec.md has no acceptance criteria',
      fix: 'add acceptance criteria to .scratch/empty/spec.md, or make sure pack.criteria prints its IDs when given its path',
    },
  ]);
});

test('a failing criteria command fails, with its output', () => {
  const dir = project(undefined, { 'scripts/criteria': 'echo "no spec at $1" >&2; exit 3' });

  const result = criteriaResult(dir);

  assert.equal(result.status, 'fail');
  assert.deepEqual(result.problems, [
    {
      key: 'pack.criteria',
      message: 'pack.criteria failed for .scratch/demo/spec.md: no spec at .scratch/demo/spec.md',
      fix: "make pack.criteria succeed for .scratch/demo/spec.md: a command printing a spec's acceptance-criterion IDs, given the spec's path",
    },
  ]);
});

test('a failing active command fails, with its output', () => {
  const dir = project(undefined, { 'scripts/active': 'echo "no .scratch folder" >&2; exit 1' });

  const result = criteriaResult(dir);

  assert.equal(result.status, 'fail');
  assert.deepEqual(result.problems, [
    {
      key: 'pack.active',
      message: 'pack.active failed: no .scratch folder',
      fix: 'make pack.active succeed: a command printing the path of each active spec, one per line',
    },
  ]);
});

test("a pack command that doesn't exist fails like a run contract command, without running it", () => {
  const result = criteriaResult(project(undefined, { 'scripts/criteria': null }));

  assert.equal(result.status, 'fail');
  assert.deepEqual(result.problems, [
    {
      key: 'pack.criteria',
      message: "pack.criteria runs ./scripts/criteria, which doesn't exist",
      fix: "add ./scripts/criteria to the project, or point pack.criteria in factory.yaml at a command printing a spec's acceptance-criterion IDs, given the spec's path",
    },
  ]);
});
