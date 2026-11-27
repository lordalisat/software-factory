import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { project, validManifest } from './fixtures.js';

const bin = fileURLToPath(new URL('../bin/factory.js', import.meta.url));
const factory = (dir, ...args) => spawnSync(process.execPath, [bin, ...args], { cwd: dir, encoding: 'utf8' });

test('factory doctor on a conforming project prints one passing line per rule and exits 0', () => {
  const { status, stdout } = factory(project(), 'doctor');

  assert.equal(stdout, '✓ manifest\n✓ manifest schema\n✓ run contract\n✓ skills lock\n✓ installed skills\n✓ pack roles\n✓ pack setup\n✓ accepted exceptions\n');
  assert.equal(status, 0);
});

test('factory doctor prints a failing rule with the key and its fix, and exits 1', () => {
  const { status, stdout } = factory(project(validManifest.replace('  check: ./check\n', '')), 'doctor');

  assert.equal(
    stdout,
    '✓ manifest\n' +
      '✗ manifest schema: run.check is missing\n' +
      '    fix: add run.check to factory.yaml: the command that runs everything a PR must pass, as CI runs it\n' +
      '- run contract: skipped\n' +
      '✓ skills lock\n' +
      '✓ installed skills\n' +
      '✓ pack roles\n' +
      '✓ pack setup\n' +
      '✓ accepted exceptions\n',
  );
  assert.equal(status, 1);
});

test('factory doctor names a run contract command that is missing, and exits 1', () => {
  const { status, stdout } = factory(project(undefined, { serve: null }), 'doctor');

  assert.equal(
    stdout,
    '✓ manifest\n' +
      '✓ manifest schema\n' +
      "✗ run contract: run.serve runs ./serve, which doesn't exist\n" +
      '    fix: add ./serve to the project, or point run.serve in factory.yaml at the command that serves the app on a throwaway database\n' +
      "✗ run contract: run.serve-stop runs ./serve, which doesn't exist\n" +
      '    fix: add ./serve to the project, or point run.serve-stop in factory.yaml at the command that stops what serve started\n' +
      '✓ skills lock\n' +
      '✓ installed skills\n' +
      '✓ pack roles\n' +
      '✓ pack setup\n' +
      '✓ accepted exceptions\n',
  );
  assert.equal(status, 1);
});

test('factory doctor prints an excused rule with its reason', () => {
  const manifest = `${validManifest}exceptions:\n  - rule: run contract\n    reason: the client owns the scripts\n`;
  const { stdout } = factory(project(manifest, { serve: null }), 'doctor');

  assert.match(stdout, /^~ run contract: excused, the client owns the scripts$/m);
});
