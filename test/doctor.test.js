import { test } from 'node:test';
import assert from 'node:assert/strict';
import { doctor } from '../src/doctor.js';
import { project, validManifest } from './fixtures.js';

test('a valid manifest passes every rule, one result per rule', () => {
  const results = doctor(project());

  assert.deepEqual(
    results.map((r) => [r.rule, r.status]),
    [
      ['manifest', 'pass'],
      ['manifest schema', 'pass'],
    ],
  );
});

const schemaResult = (dir) => doctor(dir).find((r) => r.rule === 'manifest schema');

test('a manifest missing a required key fails, naming the key with a fix', () => {
  const result = schemaResult(project(validManifest.replace('  check: ./check\n', '')));

  assert.equal(result.status, 'fail');
  assert.deepEqual(result.problems, [
    {
      key: 'run.check',
      message: 'run.check is missing',
      fix: 'add run.check to factory.yaml: the command that runs everything a PR must pass, as CI runs it',
    },
  ]);
});

test('a manifest key with the wrong type fails, naming the key and the type it needs', () => {
  const result = schemaResult(project(validManifest.replace('factory: 0.1.0', 'factory: 1')));

  assert.equal(result.status, 'fail');
  assert.deepEqual(result.problems, [
    {
      key: 'factory',
      message: 'factory is a number, not a string',
      fix: 'set factory to a string in factory.yaml: the factory version this project pins, such as 0.1.0',
    },
  ]);
});

test('an agent that is not a supported agent fails, naming the item and the supported agents', () => {
  const result = schemaResult(project(validManifest.replace('agents: [claude-code, codex', 'agents: [claude-code, cursor')));

  assert.equal(result.status, 'fail');
  assert.deepEqual(result.problems, [
    {
      key: 'agents[1]',
      message: 'agents[1] is cursor, not one of claude-code, codex, opencode, pi',
      fix: 'set agents[1] to one of claude-code, codex, opencode, pi in factory.yaml: a supported agent',
    },
  ]);
});

test('a project without a manifest fails the manifest rule with a fix, and skips the schema', () => {
  const [manifest, schema] = doctor(project(null));

  assert.equal(manifest.status, 'fail');
  assert.deepEqual(manifest.problems, [
    {
      key: 'factory.yaml',
      message: 'factory.yaml is missing',
      fix: "add factory.yaml at the project's root",
    },
  ]);
  assert.equal(schema.status, 'skip');
});

test('a manifest that is not YAML fails the manifest rule, with the parse error', () => {
  const [manifest, schema] = doctor(project('pack: [unclosed\n'));

  assert.equal(manifest.status, 'fail');
  assert.equal(manifest.problems[0].key, 'factory.yaml');
  assert.match(manifest.problems[0].message, /^factory\.yaml is not valid YAML: /);
  assert.equal(manifest.problems[0].fix, 'fix the YAML syntax in factory.yaml');
  assert.equal(schema.status, 'skip');
});

test('an empty manifest fails the schema, naming the file', () => {
  const result = schemaResult(project(''));

  assert.equal(result.status, 'fail');
  assert.deepEqual(result.problems, [
    {
      key: 'factory.yaml',
      message: 'factory.yaml is empty, not a mapping',
      fix: 'write factory.yaml as a mapping with the keys factory, pack, run, agents',
    },
  ]);
});
