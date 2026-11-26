import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { project, validManifest } from './fixtures.js';

const bin = fileURLToPath(new URL('../bin/factory.js', import.meta.url));
const factory = (dir, ...args) => spawnSync(process.execPath, [bin, ...args], { cwd: dir, encoding: 'utf8' });

test('factory doctor on a conforming project prints one passing line per rule and exits 0', () => {
  const { status, stdout } = factory(project(), 'doctor');

  assert.equal(stdout, '✓ manifest\n✓ manifest schema\n');
  assert.equal(status, 0);
});

test('factory doctor prints a failing rule with the key and its fix, and exits 1', () => {
  const { status, stdout } = factory(project(validManifest.replace('  check: ./check\n', '')), 'doctor');

  assert.equal(
    stdout,
    '✓ manifest\n' +
      '✗ manifest schema: run.check is missing\n' +
      '    fix: add run.check to factory.yaml: the command that runs everything a PR must pass, as CI runs it\n',
  );
  assert.equal(status, 1);
});
