import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { doctorCommand } from '../src/doctor.js';
import { ADAPTERS as INIT_ADAPTERS } from '../src/init.js';
import { home, project, validManifest } from './fixtures.js';

const repo = fileURLToPath(new URL('..', import.meta.url));
const bin = join(repo, 'bin', 'factory.js');
const read = (path) => readFileSync(join(repo, path), 'utf8');

/** A project whose doctor fails on the manifest schema, pinning `pin`. */
const failing = (pin = '0.1.0') => project(validManifest.replace('  check: ./check\n', '').replace('factory: 0.1.0', `factory: ${pin}`));
const SHA = '0123456789abcdef0123456789abcdef01234567';
const schemaFailure = '✗ manifest schema: run.check is missing\n    fix: add run.check to factory.yaml: the command that runs everything a PR must pass, as CI runs it';

/**
 * An `npx` stub on PATH that records its arguments and runs this checkout's CLI with what follows the package,
 * so an adapter's `npx ... <package> doctor ...` runs the doctor under test.
 */
function npxStub() {
  const dir = mkdtempSync(join(tmpdir(), 'factory-npx-'));
  const calls = join(dir, 'calls');
  writeFileSync(
    join(dir, 'npx'),
    `#!${process.execPath}
const { appendFileSync } = process.getBuiltinModule('node:fs');
const { spawnSync } = process.getBuiltinModule('node:child_process');
const args = process.argv.slice(2);
appendFileSync(${JSON.stringify(calls)}, JSON.stringify({ args, cwd: process.cwd() }) + '\\n');
const rest = args.slice(args.findIndex((a) => a.startsWith('github:')) + 1);
const { status } = spawnSync(process.execPath, [${JSON.stringify(bin)}, ...rest], { stdio: 'inherit' });
process.exit(status);
`,
    { mode: 0o755 },
  );
  // The temp dirs may sit inside a real repo, so git says "not a repo" unless a test says otherwise.
  writeFileSync(join(dir, 'git'), '#!/bin/sh\nexit 128\n', { mode: 0o755 });
  return { dir, calls: () => readFileSync(calls, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) };
}

/** The environment a session hook runs in: the stubs first on PATH, and a temp HOME. */
const hookEnv = (stub, extra = {}) => ({ ...process.env, PATH: `${stub.dir}:${process.env.PATH}`, HOME: home(), ...extra });

/** The adapter files `factory init` copies, and where each lands in a project: one per agent. */
const ADAPTERS = Object.fromEntries(Object.entries(INIT_ADAPTERS).map(([agent, [files]]) => [agent, files]));

// The session-start output.

function sessionStart(dir, personal = home()) {
  let stdout = '';
  const status = doctorCommand(['--session-start'], { cwd: dir, env: { HOME: personal }, out: (s) => (stdout += s), err: () => {} });
  return { status, stdout };
}

test('factory doctor --session-start prints nothing for a conforming project', () => {
  const { status, stdout } = sessionStart(project());

  assert.equal(stdout, '');
  assert.equal(status, 0);
});

test('factory doctor --session-start shows a failing rule to the person and the agent, and exits 0 so it never blocks the session', () => {
  const { status, stdout } = sessionStart(failing());

  const output = JSON.parse(stdout);
  assert.match(output.systemMessage, /^factory doctor: /);
  assert.ok(output.systemMessage.includes(schemaFailure));
  assert.equal(output.hookSpecificOutput.hookEventName, 'SessionStart');
  assert.ok(output.hookSpecificOutput.additionalContext.includes(schemaFailure));
  assert.doesNotMatch(output.systemMessage, /✓|skipped/);
  assert.equal(status, 0);
});

test('factory doctor --session-start says, in one line, when the session runs the factory from a commit rather than a release', () => {
  const { status, stdout } = sessionStart(project(validManifest.replace('factory: 0.1.0', `factory: "${SHA}"`)));

  const lines = JSON.parse(stdout).systemMessage.split('\n').filter((line) => line.includes('not a release'));
  assert.deepEqual(lines, [`! pin: factory.yaml pins commit ${SHA}, so this session runs the factory from a commit, not a release`]);
  assert.equal(status, 0);
  assert.doesNotMatch(sessionStart(project()).stdout, /not a release/);
});

test('factory doctor --session-start shows warnings too', () => {
  const { stdout } = sessionStart(project(), home('.claude/skills/tdd'));

  assert.match(JSON.parse(stdout).systemMessage, /^! shadowing: tdd in ~\/\.claude\/skills shadows the project's tdd$/m);
});

// The adapters.

test("the example project's session hooks are copies of the adapters factory init writes", () => {
  for (const [agent, [source, target]] of Object.entries(ADAPTERS)) {
    assert.equal(read(`example/${target}`), read(source), agent);
  }
});

test('every agent the example lists has a session hook adapter', () => {
  const agents = /^agents: \[(.*)\]$/m.exec(read('example/factory.yaml'))[1].split(', ');
  assert.deepEqual(agents, Object.keys(ADAPTERS));
});

test('the adapters are shipped with the release', () => {
  assert.ok(JSON.parse(read('package.json')).files.includes('adapters'));
});

/** The SessionStart commands of a Claude Code settings.json or a Codex hooks.json. */
const sessionStartCommands = (path) =>
  JSON.parse(read(path)).hooks.SessionStart.flatMap((group) => group.hooks.map((hook) => (assert.equal(hook.type, 'command'), hook.command)));

for (const [agent, extra] of [
  ['claude-code', (dir) => ({ env: { CLAUDE_PROJECT_DIR: dir }, cwd: tmpdir() })],
  ['codex', (dir) => ({ env: {}, cwd: dir })],
]) {
  test(`the ${agent} SessionStart hook runs the doctor at the release factory.yaml pins, and relays a failure`, () => {
    const stub = npxStub();
    const dir = failing();
    const { env, cwd } = extra(dir);
    const [command] = sessionStartCommands(ADAPTERS[agent][0]);

    const { status, stdout } = spawnSync('sh', ['-c', command], { cwd, encoding: 'utf8', env: hookEnv(stub, env) });

    assert.equal(status, 0);
    assert.ok(JSON.parse(stdout).systemMessage.includes(schemaFailure));
    const [call] = stub.calls();
    assert.deepEqual(call.args, ['-y', '--allow-git=root', 'github:lordalisat/software-factory#v0.1.0', 'doctor', '--session-start']);
  });

  test(`the ${agent} SessionStart hook runs the doctor at the commit or release factory.yaml pins, quoted or not`, () => {
    const [command] = sessionStartCommands(ADAPTERS[agent][0]);
    for (const [pin, ref] of [[SHA, SHA], [`"${SHA}"`, SHA], [`'${SHA}'`, SHA], ['"0.1.0"', 'v0.1.0']]) {
      const stub = npxStub();
      const { env, cwd } = extra(failing(pin));

      spawnSync('sh', ['-c', command], { cwd, encoding: 'utf8', env: hookEnv(stub, env) });

      assert.equal(stub.calls()[0].args[2], `github:lordalisat/software-factory#${ref}`, pin);
    }
  });

  test(`the ${agent} SessionStart hook says so when the factory CLI itself can't run`, () => {
    const stub = npxStub();
    writeFileSync(join(stub.dir, 'npx'), '#!/bin/sh\necho "npm error could not resolve" >&2\nexit 1\n', { mode: 0o755 });
    const { env, cwd } = extra(failing(SHA));
    const [command] = sessionStartCommands(ADAPTERS[agent][0]);

    const { status, stdout } = spawnSync('sh', ['-c', command], { cwd, encoding: 'utf8', env: hookEnv(stub, env) });

    assert.equal(status, 0);
    assert.equal(JSON.parse(stdout).systemMessage, `factory doctor didn't run: npx github:lordalisat/software-factory#${SHA} failed, so nothing checked this project at session start`);
  });
}

test('the codex SessionStart hook runs from the project root when the session starts in a subfolder', () => {
  const stub = npxStub();
  const dir = failing();
  mkdirSync(join(dir, 'src'));
  const [command] = sessionStartCommands(ADAPTERS.codex[0]);

  // A fake git that reports the project as the repo's top level.
  writeFileSync(join(stub.dir, 'git'), `#!/bin/sh\necho ${JSON.stringify(dir)}\n`, { mode: 0o755 });
  const { stdout } = spawnSync('sh', ['-c', command], { cwd: join(dir, 'src'), encoding: 'utf8', env: hookEnv(stub) });

  assert.ok(JSON.parse(stdout).systemMessage.includes(schemaFailure));
});

/** Run `fn` with the npx stub first on PATH and a temp HOME, for adapters that run in the agent's own process. */
async function withStub(fn) {
  const saved = { PATH: process.env.PATH, HOME: process.env.HOME };
  const stub = npxStub();
  Object.assign(process.env, { PATH: `${stub.dir}:${process.env.PATH}`, HOME: home() });
  try {
    return await fn(stub);
  } finally {
    Object.assign(process.env, saved);
  }
}

test('the opencode plugin shows a failing doctor as a toast when a session is created', async () => {
  const { FactoryDoctor } = await import(join(repo, ADAPTERS.opencode[0]));
  const toasts = [];
  const client = { tui: { showToast: async ({ body }) => toasts.push(body) } };

  await withStub(async (stub) => {
    const hooks = await FactoryDoctor({ client, directory: failing() });
    await hooks.event({ event: { type: 'session.updated' } });
    assert.equal(toasts.length, 0, 'only a new session runs the doctor');

    await hooks.event({ event: { type: 'session.created' } });
    assert.equal(stub.calls().length, 1);
  });

  assert.equal(toasts.length, 1);
  assert.equal(toasts[0].variant, 'error');
  assert.ok(toasts[0].message.includes(schemaFailure));
});

test('the opencode plugin stays quiet when the doctor passes', async () => {
  const { FactoryDoctor } = await import(join(repo, ADAPTERS.opencode[0]));
  const toasts = [];
  const client = { tui: { showToast: async ({ body }) => toasts.push(body) } };

  await withStub(async () => {
    const hooks = await FactoryDoctor({ client, directory: project() });
    await hooks.event({ event: { type: 'session.created' } });
  });

  assert.deepEqual(toasts, []);
});

/** Load the Pi extension with a fake `pi`, returning its session_start handler. */
async function piSessionStart() {
  const { default: extension } = await import(join(repo, ADAPTERS.pi[0]));
  const handlers = {};
  await extension({ on: (event, handler) => (handlers[event] = handler) });
  return handlers.session_start;
}

test('the pi extension notifies a failing doctor at session start', async () => {
  const handler = await piSessionStart();
  const notes = [];
  const ctx = { cwd: failing(), hasUI: true, ui: { notify: (message, level) => notes.push({ message, level }) } };

  await withStub(() => handler({ reason: 'startup' }, ctx));

  assert.equal(notes.length, 1);
  assert.equal(notes[0].level, 'error');
  assert.ok(notes[0].message.includes(schemaFailure));
});

test('the pi extension notifies a warning-only doctor as a warning, and skips a reload', async () => {
  const handler = await piSessionStart();
  const notes = [];
  const ctx = { cwd: project(), hasUI: true, ui: { notify: (message, level) => notes.push({ message, level }) } };

  await withStub(async () => {
    process.env.HOME = home('.claude/skills/tdd');
    await handler({ reason: 'reload' }, ctx);
    assert.equal(notes.length, 0);
    await handler({ reason: 'resume' }, ctx);
  });

  assert.equal(notes.length, 1);
  assert.equal(notes[0].level, 'warning');
});

test('the opencode plugin and the pi extension run the doctor at the release or the commit factory.yaml pins', async () => {
  const { FactoryDoctor } = await import(join(repo, ADAPTERS.opencode[0]));
  const handler = await piSessionStart();
  const client = { tui: { showToast: async () => {} } };
  const ctx = (cwd) => ({ cwd, hasUI: true, ui: { notify: () => {} } });

  const refs = await withStub(async (stub) => {
    for (const pin of ['0.1.0', SHA, `"${SHA}"`, "'0.1.0'"]) {
      await (await FactoryDoctor({ client, directory: failing(pin) })).event({ event: { type: 'session.created' } });
      await handler({ reason: 'startup' }, ctx(failing(pin)));
    }
    return stub.calls().map((call) => call.args[2].split('#')[1]);
  });

  assert.deepEqual(refs, ['v0.1.0', 'v0.1.0', SHA, SHA, SHA, SHA, 'v0.1.0', 'v0.1.0']);
});
