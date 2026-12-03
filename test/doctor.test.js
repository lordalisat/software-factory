import { test } from 'node:test';
import assert from 'node:assert/strict';
import { doctor, project, validManifest, ruleResult } from './fixtures.js';

test('a conforming project passes every rule, one result per rule', () => {
  const results = doctor(project());

  assert.deepEqual(
    results.map((r) => [r.rule, r.status]),
    [
      ['manifest', 'pass'],
      ['manifest schema', 'pass'],
      ['run contract', 'pass'],
      ['skills lock', 'pass'],
      ['installed skills', 'pass'],
      ['skills mirror', 'pass'],
      ['pack roles', 'pass'],
      ['pack setup', 'pass'],
      ['CI workflow', 'pass'],
      ['agent files', 'pass'],
      ['accepted exceptions', 'pass'],
      ['shadowing', 'pass'],
    ],
  );
});

const schemaResult = (dir) => ruleResult(dir, 'manifest schema');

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
      fix: "set factory to a string in factory.yaml, in quotes so YAML doesn't read it as a number: the release this project pins, such as 0.1.0, or a commit of the factory to try before its release",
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
      fix: 'write factory.yaml as a mapping with the keys factory, pack, run, agents, exceptions',
    },
  ]);
});

test('a project with no agents fails, asking for at least one', () => {
  const result = schemaResult(project(validManifest.replace('agents: [claude-code, codex, opencode, pi]', 'agents: []')));

  assert.equal(result.status, 'fail');
  assert.deepEqual(result.problems, [
    {
      key: 'agents',
      message: 'agents is empty',
      fix: 'add at least one item to agents in factory.yaml: the supported agents this project uses, such as [claude-code, codex]',
    },
  ]);
});

test('a UI width that is not a positive whole number fails, naming the item', () => {
  const result = schemaResult(project(validManifest.replace('ui: [390, 1280]', 'ui: [390.5, 1280]')));

  assert.equal(result.status, 'fail');
  assert.deepEqual(result.problems, [
    {
      key: 'run.ui[0]',
      message: 'run.ui[0] is 390.5, not a positive whole number',
      fix: 'set run.ui[0] to a positive whole number in factory.yaml: a width in pixels',
    },
  ]);
});

test('a factory version that is not semver fails, naming the shape it needs', () => {
  const result = schemaResult(project(validManifest.replace('factory: 0.1.0', 'factory: latest')));

  assert.equal(result.status, 'fail');
  assert.deepEqual(result.problems, [
    {
      key: 'factory',
      message: 'factory is latest, not a version like 1.2.3 or a full commit sha',
      fix: 'set factory to a version like 1.2.3 or a full commit sha in factory.yaml: the release this project pins, such as 0.1.0, or a commit of the factory to try before its release',
    },
  ]);
});

test('a factory pin may be a full commit sha of the factory, but not a short one', () => {
  const sha = '0123456789abcdef0123456789abcdef01234567';
  assert.equal(schemaResult(project(validManifest.replace('factory: 0.1.0', `factory: ${sha}`))).status, 'pass');
  assert.equal(schemaResult(project(validManifest.replace('factory: 0.1.0', 'factory: 0123456'))).status, 'fail');
});

test('a key the manifest does not know fails, listing the keys it could be', () => {
  const result = schemaResult(project(validManifest.replace('  seed: ./seed', '  sed: ./seed')));

  assert.equal(result.status, 'fail');
  assert.deepEqual(result.problems, [
    {
      key: 'run.sed',
      message: 'run.sed is not a manifest key',
      fix: 'remove run.sed from factory.yaml, or rename it to one of run.check, run.serve, run.serve-stop, run.seed, run.test-one, run.ui, run.coverage',
    },
  ]);
});

test('a pack that is not a known pack fails, naming the packs there are', () => {
  const result = schemaResult(project(validManifest.replace('pack: pocock', 'pack: openspec')));

  assert.equal(result.status, 'fail');
  assert.deepEqual(result.problems, [
    {
      key: 'pack',
      message: 'pack is openspec, not one of pocock',
      fix: 'set pack to one of pocock in factory.yaml: the pack this project writes its specs with',
    },
  ]);
});

const withCoverage = (coverage) => validManifest.replace('  ui: [390, 1280]', `  ui: [390, 1280]\n  coverage: ${coverage}`);

test('a run contract may name a coverage command and the report it writes', () => {
  const result = ruleResult(
    project(withCoverage('{ command: ./coverage, report: coverage/lcov.info }'), { coverage: 'true' }),
    'manifest schema',
  );

  assert.equal(result.status, 'pass');
});

test("a coverage role without its report's path fails, naming the key", () => {
  const result = schemaResult(project(withCoverage('{ command: ./coverage }'), { coverage: 'true' }));

  assert.equal(result.status, 'fail');
  assert.deepEqual(result.problems, [
    {
      key: 'run.coverage.report',
      message: 'run.coverage.report is missing',
      fix: 'add run.coverage.report to factory.yaml: the path of the lcov or Cobertura report the coverage command writes, such as coverage/lcov.info',
    },
  ]);
});

const noUi = validManifest.replace('  serve: ./serve\n  serve-stop: ./serve stop\n', '').replace('ui: [390, 1280]', 'ui: []');

test('a project with no UI needs no serve or serve-stop', () => {
  assert.equal(schemaResult(project(noUi)).status, 'pass');
  assert.equal(ruleResult(project(noUi), 'run contract').status, 'pass');
});

test('a project with a UI needs serve and serve-stop, naming the UI as why', () => {
  const result = schemaResult(project(noUi.replace('ui: []', 'ui: [390]')));

  assert.equal(result.status, 'fail');
  assert.deepEqual(result.problems, [
    {
      key: 'run.serve',
      message: 'run.serve is missing, and run.ui names widths to review the UI at',
      fix: 'add run.serve to factory.yaml, or set run.ui to [] when the project has no UI: the command that serves the app or service on a throwaway database with no data, printing a `url: <its URL>` line and, when it has sign-in, a `login: <how to sign in>` line, stoppable by serve-stop from the same checkout: it tags what it starts with the checkout, or keeps its PIDs or state under it',
    },
    {
      key: 'run.serve-stop',
      message: 'run.serve-stop is missing, and run.ui names widths to review the UI at',
      fix: 'add run.serve-stop to factory.yaml, or set run.ui to [] when the project has no UI: the command that stops what serve started from the checkout it runs in, and nothing else, exiting 0 when nothing is serving',
    },
  ]);
});

test('serve without serve-stop fails, since what serve starts must be stoppable', () => {
  const result = schemaResult(project(noUi.replace('  seed: ./seed\n', '  serve: ./serve\n  seed: ./seed\n')));

  assert.equal(result.status, 'fail');
  assert.deepEqual(result.problems, [
    {
      key: 'run.serve-stop',
      message: 'run.serve-stop is missing, and run.serve names a command that serves the app',
      fix: 'add run.serve-stop to factory.yaml, or remove run.serve: the command that stops what serve started from the checkout it runs in, and nothing else, exiting 0 when nothing is serving',
    },
  ]);
});
