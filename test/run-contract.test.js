import { test } from 'node:test';
import { chmodSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { doctor } from '../src/doctor.js';
import { project, validManifest, ruleResult } from './fixtures.js';


test("a run contract command that doesn't exist fails, naming the role and the command", () => {
  const result = ruleResult(project(undefined, { seed: null }), 'run contract');

  assert.equal(result.status, 'fail');
  assert.deepEqual(result.problems, [
    {
      key: 'run.seed',
      message: "run.seed runs ./seed, which doesn't exist",
      fix: 'add ./seed to the project, or point run.seed in factory.yaml at the command that seeds data in every state a screen can show',
    },
  ]);
});

test("a run contract command that isn't executable fails, naming the role and the command", () => {
  const dir = project();
  chmodSync(join(dir, 'covered'), 0o644);

  const result = ruleResult(dir, 'run contract');

  assert.equal(result.status, 'fail');
  assert.deepEqual(result.problems, [
    {
      key: 'run.covered',
      message: "run.covered runs ./covered, which isn't executable",
      fix: 'make ./covered executable (chmod +x ./covered), or point run.covered in factory.yaml at the command printing the acceptance-criterion IDs that have a test naming them',
    },
  ]);
});

test('a run contract command is found on PATH when it names a program, not a path', () => {
  const manifest = validManifest
    .replace('test-one: ./check --one', 'test-one: sh -c true')
    .replace('covered: ./covered', 'covered: no-such-program-in-factory-tests --ids');

  const result = ruleResult(project(manifest), 'run contract');

  assert.equal(result.status, 'fail');
  assert.deepEqual(result.problems, [
    {
      key: 'run.covered',
      message: "run.covered runs no-such-program-in-factory-tests, which doesn't exist",
      fix: 'install no-such-program-in-factory-tests on PATH, or point run.covered in factory.yaml at the command printing the acceptance-criterion IDs that have a test naming them',
    },
  ]);
});

test('the doctor never runs check', () => {
  const dir = project();

  doctor(dir);

  assert.equal(existsSync(join(dir, 'check-ran')), false);
});

test('a schema problem outside the run contract does not hide a missing command', () => {
  const manifest = validManifest.replace('agents: [claude-code,', 'agents: [cursor,');

  const result = ruleResult(project(manifest, { serve: null }), 'run contract');

  assert.equal(result.status, 'fail');
  assert.deepEqual(
    result.problems.map((p) => p.key),
    ['run.serve', 'run.serve-stop'],
  );
});
