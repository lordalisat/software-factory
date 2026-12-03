import { test } from 'node:test';
import { chmodSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { doctor, project, validManifest, ruleResult } from './fixtures.js';


test("a run contract command that doesn't exist fails, naming the role and the command", () => {
  const result = ruleResult(project(undefined, { seed: null }), 'run contract');

  assert.equal(result.status, 'fail');
  assert.deepEqual(result.problems, [
    {
      key: 'run.seed',
      message: "run.seed runs ./seed, which doesn't exist",
      fix: 'add ./seed to the project, or point run.seed in factory.yaml at the command that loads a named state a screen can show (one is `empty`) into what serve started, and with no argument lists the states, one per line',
    },
  ]);
});

test("a run contract command that isn't executable fails, naming the role and the command", () => {
  const dir = project();
  chmodSync(join(dir, 'seed'), 0o644);

  const result = ruleResult(dir, 'run contract');

  assert.equal(result.status, 'fail');
  assert.deepEqual(result.problems, [
    {
      key: 'run.seed',
      message: "run.seed runs ./seed, which isn't executable",
      fix: 'make ./seed executable (chmod +x ./seed), or point run.seed in factory.yaml at the command that loads a named state a screen can show (one is `empty`) into what serve started, and with no argument lists the states, one per line',
    },
  ]);
});

test('a run contract command is found on PATH when it names a program, not a path', () => {
  const manifest = validManifest
    .replace('serve-stop: ./serve stop', 'serve-stop: sh -c true')
    .replace('test-one: ./check --one', 'test-one: no-such-program-in-factory-tests --one');

  const result = ruleResult(project(manifest), 'run contract');

  assert.equal(result.status, 'fail');
  assert.deepEqual(result.problems, [
    {
      key: 'run.test-one',
      message: "run.test-one runs no-such-program-in-factory-tests, which doesn't exist",
      fix: 'install no-such-program-in-factory-tests on PATH, or point run.test-one in factory.yaml at the command that runs a single test file or name',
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

test("a coverage command that doesn't exist fails, naming the role", () => {
  const manifest = validManifest.replace(
    '  ui: [390, 1280]',
    '  ui: [390, 1280]\n  coverage: { command: ./coverage, report: coverage/lcov.info }',
  );

  const result = ruleResult(project(manifest), 'run contract');

  assert.equal(result.status, 'fail');
  assert.deepEqual(result.problems, [
    {
      key: 'run.coverage.command',
      message: "run.coverage.command runs ./coverage, which doesn't exist",
      fix: 'add ./coverage to the project, or point run.coverage.command in factory.yaml at the command that runs the tests with coverage',
    },
  ]);
});

test("a coverage command that isn't executable fails, naming the role", () => {
  const manifest = validManifest.replace(
    '  ui: [390, 1280]',
    '  ui: [390, 1280]\n  coverage: { command: ./coverage, report: coverage/lcov.info }',
  );
  const dir = project(manifest, { coverage: 'true' });
  chmodSync(join(dir, 'coverage'), 0o644);

  const result = ruleResult(dir, 'run contract');

  assert.deepEqual(
    result.problems.map((p) => p.message),
    ["run.coverage.command runs ./coverage, which isn't executable"],
  );
});
