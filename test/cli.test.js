import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { home, project, validManifest } from './fixtures.js';

const bin = fileURLToPath(new URL('../bin/factory.js', import.meta.url));
/** Run the CLI in `dir`, with `personal` as HOME so it never reads the real home folder. */
const factoryWith = (personal, dir, ...args) =>
  spawnSync(process.execPath, [bin, ...args], { cwd: dir, encoding: 'utf8', env: { ...process.env, HOME: personal } });
const factory = (dir, ...args) => factoryWith(home(), dir, ...args);

test('factory doctor on a conforming project prints one passing line per rule and exits 0', () => {
  const { status, stdout } = factory(project(), 'doctor');

  assert.equal(stdout, '✓ manifest\n✓ manifest schema\n✓ run contract\n✓ skills lock\n✓ installed skills\n✓ skills mirror\n✓ pack roles\n✓ pack setup\n✓ CI workflow\n✓ agent files\n✓ accepted exceptions\n✓ shadowing\n');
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
      '✓ skills mirror\n' +
      '✓ pack roles\n' +
      '✓ pack setup\n' +
      '✓ CI workflow\n' +
      '✓ agent files\n' +
      '✓ accepted exceptions\n' +
      '✓ shadowing\n',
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
      '    fix: add ./serve to the project, or point run.serve in factory.yaml at the command that serves the app or service on a throwaway database with no data, printing a `url: <its URL>` line and, when it has sign-in, a `login: <how to sign in>` line, stoppable by serve-stop from the same checkout: it tags what it starts with the checkout, or keeps its PIDs or state under it\n' +
      "✗ run contract: run.serve-stop runs ./serve, which doesn't exist\n" +
      '    fix: add ./serve to the project, or point run.serve-stop in factory.yaml at the command that stops what serve started from the checkout it runs in, and nothing else, exiting 0 when nothing is serving\n' +
      '✓ skills lock\n' +
      '✓ installed skills\n' +
      '✓ skills mirror\n' +
      '✓ pack roles\n' +
      '✓ pack setup\n' +
      '✓ CI workflow\n' +
      '✓ agent files\n' +
      '✓ accepted exceptions\n' +
      '✓ shadowing\n',
  );
  assert.equal(status, 1);
});

test('factory doctor prints an excused rule with its reason', () => {
  const manifest = `${validManifest}exceptions:\n  - rule: run contract\n    reason: the client owns the scripts\n`;
  const { stdout } = factory(project(manifest, { serve: null }), 'doctor');

  assert.match(stdout, /^~ run contract: excused, the client owns the scripts$/m);
});

test('factory doctor prints a shadowed skill as a warning with its fix, and still exits 0', () => {
  const { status, stdout } = factoryWith(home('.claude/skills/tdd'), project(), 'doctor');

  assert.match(
    stdout,
    /^! shadowing: tdd in ~\/\.claude\/skills shadows the project's tdd\n {4}fix: remove ~\/\.claude\/skills\/tdd, or rename it; the project pins tdd$/m,
  );
  assert.equal(status, 0);
});

test('factory find-shadowed names each given skill a personal folder shadows, and exits 1', () => {
  const personal = home('.claude/skills/code-review', '.pi/agent/skills/code-review', '.agents/skills/tdd');
  const { status, stdout } = factoryWith(personal, project(), 'find-shadowed', 'code-review', 'open-pr');

  assert.equal(
    stdout,
    "code-review in ~/.claude/skills shadows the project's code-review\n" +
      '    fix: remove ~/.claude/skills/code-review, or rename it; the project pins code-review\n' +
      "code-review in ~/.pi/agent/skills shadows the project's code-review\n" +
      '    fix: remove ~/.pi/agent/skills/code-review, or rename it; the project pins code-review\n',
  );
  assert.equal(status, 1);
});

test('factory find-shadowed prints nothing and exits 0 when no given skill is shadowed', () => {
  const { status, stdout } = factoryWith(home('.claude/skills/tdd'), project(), 'find-shadowed', 'code-review');

  assert.equal(stdout, '');
  assert.equal(status, 0);
});

test('factory find-shadowed without a skill is a usage error', () => {
  const { status, stderr } = factory(project(), 'find-shadowed');

  assert.match(stderr, /^usage: factory find-shadowed <skill>\.\.\./);
  assert.equal(status, 2);
});

test('factory clean-up is a command, listed in the usage', () => {
  const { status, stderr } = factory(project(), 'clean-up', '--bogus');
  assert.match(stderr, /^usage: factory clean-up \[--session\] \[-n\]/);
  assert.equal(status, 2);

  assert.match(factory(project(), 'help').stdout, /^ {2}clean-up \[--session\] \[-n\]$/m);
});

test('factory --version and -v print the version the factory ships as, from its package.json', () => {
  for (const flag of ['--version', '-v']) {
    const { status, stdout } = factory(project(), flag);
    // The release bumps package.json, so the expected version is read from it, the source the flag names.
    assert.equal(stdout, `${JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version}\n`, flag);
    assert.match(stdout, /^\d+\.\d+\.\d+(-[\w.]+)?\n$/);
    assert.equal(status, 0);
  }
});
