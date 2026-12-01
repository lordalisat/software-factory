import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn as realSpawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { run } from '../src/run.js';

// `factory run` with one batch. No test starts a container or an agent: git, the container runtime and the
// devcontainer CLI are recorded fakes, and the batch's container is a node process printing a canned event stream.

const GITHUB_TOKEN = 'github_pat_SECRET1';
const AGENT_TOKEN = 'sk-ant-oat01-SECRET2';
const CREDENTIALS = { FACTORY_GITHUB_TOKEN: GITHUB_TOKEN, CLAUDE_CODE_OAUTH_TOKEN: AGENT_TOKEN };

/** A checkout: a folder with a devcontainer and a manifest listing claude-code. */
function checkout({ devcontainer = '{\n  // a comment\n  "image": "node:24",\n  "remoteUser": "node",\n  "postCreateCommand": "npx skills install",\n}\n', agents = '[claude-code]' } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'factory-checkout-'));
  writeFileSync(join(dir, 'factory.yaml'), `agents: ${agents}\n`);
  if (devcontainer !== null) {
    mkdirSync(join(dir, '.devcontainer'));
    writeFileSync(join(dir, '.devcontainer', 'devcontainer.json'), devcontainer);
  }
  return dir;
}

/** A fake git for the checkout at `top`: it answers what `factory run` asks, and records every call. */
function fakeGit(top, { origin = 'git@github.com:acme/shop.git' } = {}) {
  const calls = [];
  const git = (args) => {
    calls.push(args);
    const key = args.join(' ');
    if (key === 'rev-parse --show-toplevel') return `${top}\n`;
    if (key === 'rev-parse --path-format=absolute --git-common-dir') return `${top}/.git\n`;
    if (key === 'remote get-url origin') return `${origin}\n`;
    if (key.startsWith('config --get user.')) return args[2] === 'user.name' ? 'Pat\n' : 'pat@example.com\n';
    if (args[0] === 'clone') mkdirSync(args.at(-1), { recursive: true });
    return '';
  };
  return { git, calls };
}

/**
 * A fake spawnSync for the runtime and the devcontainer CLI: `missing` programs aren't installed,
 * and a call whose joined args match `failing` exits 1 with that stderr.
 */
function fakeExec({ missing = [], failing } = {}) {
  const calls = [];
  const exec = (program, args, options) => {
    calls.push({ program, args, options });
    if (missing.includes(program) || (program === 'npx' && missing.includes('npx'))) return { error: { code: 'ENOENT' }, status: null };
    if (failing && `${program} ${args.join(' ')}`.includes(failing)) return { status: 1, stdout: '', stderr: 'the build broke\n' };
    return { status: 0, stdout: '', stderr: '' };
  };
  return { exec, calls };
}

/** A fake spawn for the batch's container: records its args and env, and prints `lines` from a node process. */
function fakeSpawn(lines = [], status = 0) {
  const calls = [];
  const spawn = (program, args, options) => {
    calls.push({ program, args, options });
    const script = `for (const l of ${JSON.stringify(lines)}) process.stdout.write(l + '\\n'); process.stderr.write('restored ${GITHUB_TOKEN}\\n'); process.exit(${status});`;
    return realSpawn(process.execPath, ['-e', script], { stdio: ['ignore', 'pipe', 'pipe'] });
  };
  return { spawn, calls };
}

const passing = () => [{ rule: 'manifest', status: 'pass', problems: [] }];

function harness({ top = checkout(), cwd = top, env = CREDENTIALS, doctor = passing, exec = fakeExec(), spawn = fakeSpawn(), git = fakeGit(top) } = {}) {
  let out = '';
  let err = '';
  const io = { cwd, env: { PATH: '/usr/bin', HOME: '/home/pat', ...env }, out: (s) => (out += s), err: (s) => (err += s) };
  const deps = { doctor, exec: exec.exec, spawn: spawn.spawn, git: git.git, now: () => new Date('2026-12-01T09:30:00Z') };
  return {
    top,
    exec,
    spawn,
    git,
    go: async (args = ['specs/shop.md', '.scratch/shop/issues/01-cart.md']) => ({ status: await run(args, io, deps), out, err }),
  };
}

test('a project below the checkout\'s root runs from its own folder in the clone, with the run folder at the root', async () => {
  const top = mkdtempSync(join(tmpdir(), 'factory-repo-'));
  const project = checkout();
  const cwd = join(top, 'example');
  mkdirSync(cwd);
  for (const path of ['factory.yaml', '.devcontainer']) cpSync(join(project, path), join(cwd, path), { recursive: true });
  const h = harness({ top, cwd, git: fakeGit(top) });
  const { status } = await h.go();

  assert.equal(status, 0);
  const { args } = h.spawn.calls[0];
  assert.equal(args[args.indexOf('-w') + 1], join(runDir(top), '1', 'code', 'example'));
  const build = h.exec.calls.find((c) => c.args.includes('build'));
  assert.equal(build.args[build.args.indexOf('--workspace-folder') + 1], cwd);
});

const runDir = (top) => join(top, '.factory', 'runs', '2026-12-01T09-30-00');

test('without the GitHub token or the agent credential it starts nothing, and says how to get each', async () => {
  const h = harness({ env: {} });
  const { status, err } = await h.go();

  assert.equal(status, 1);
  assert.match(err, /FACTORY_GITHUB_TOKEN.*fine-grained GitHub token.*Contents.*Pull requests/s);
  assert.match(err, /CLAUDE_CODE_OAUTH_TOKEN.*claude setup-token/s);
  assert.deepEqual(h.spawn.calls, []);
});

test('a failing doctor stops it before any container, naming the rule and its fix', async () => {
  const doctor = () => [{ rule: 'skills lock', status: 'fail', problems: [{ message: 'tdd is missing', fix: 'run npx skills add' }] }];
  const h = harness({ doctor });
  const { status, err } = await h.go();

  assert.equal(status, 1);
  assert.match(err, /the doctor fails/);
  assert.match(err, /skills lock: tdd is missing\n\s+fix: run npx skills add/);
  assert.deepEqual(h.spawn.calls, []);
});

test("a devcontainer that doesn't build stops it before any container, with the build's output", async () => {
  const h = harness({ exec: fakeExec({ failing: '@devcontainers/cli' }) });
  const { status, err } = await h.go();

  assert.equal(status, 1);
  assert.match(err, /the devcontainer doesn't build/);
  assert.match(err, /the build broke/);
  assert.deepEqual(h.spawn.calls, []);
});

test('without a devcontainer, a container runtime or Claude Code in the manifest, it names each fix', async () => {
  const h = harness({ top: checkout({ devcontainer: null, agents: '[codex]' }), exec: fakeExec({ missing: ['podman', 'docker'] }) });
  const { status, err } = await h.go();

  assert.equal(status, 1);
  assert.match(err, /\.devcontainer\/devcontainer\.json/);
  assert.match(err, /install podman or docker/);
  assert.match(err, /claude-code/);
  assert.deepEqual(h.spawn.calls, []);
});

test('it needs a spec and at least one item of the batch', async () => {
  const h = harness();
  const { status, err } = await h.go(['specs/shop.md']);

  assert.equal(status, 2);
  assert.match(err, /usage: factory run <spec-path> <item>/);
});

// The batch's container

test("the batch's code is a shared clone of the checkout, its remote pointed at GitHub over https", async () => {
  const h = harness();
  await h.go();

  const code = join(runDir(h.top), '1', 'code');
  assert.deepEqual(h.git.calls.find((a) => a[0] === 'clone'), ['clone', '--shared', '--quiet', h.top, code]);
  assert.ok(h.git.calls.some((a) => a.join(' ') === `-C ${code} remote set-url origin https://github.com/acme/shop.git`));
  assert.ok(!h.git.calls.some((a) => a[0] === 'worktree'));
});

test('the container gets only the read-only objects, the run folder, the cache volume and the two tokens', async () => {
  const h = harness();
  const { status } = await h.go();

  assert.equal(status, 0);
  const [{ program, args, options }] = h.spawn.calls;
  assert.equal(program, 'podman');
  const flagged = (flag) => args.flatMap((a, i) => (args[i - 1] === flag ? [a] : []));
  assert.deepEqual(flagged('-v'), [
    `${h.top}/.git/objects:${h.top}/.git/objects:ro`,
    `${runDir(h.top)}:${runDir(h.top)}`,
    'factory-cache:/factory-cache',
  ]);
  const envNames = flagged('-e').map((e) => e.split('=')[0]);
  assert.deepEqual(envNames.sort(), ['CLAUDE_CODE_OAUTH_TOKEN', 'FACTORY_PROMPT', 'GH_TOKEN', 'NUGET_PACKAGES', 'npm_config_cache'].sort());
  // The tokens pass by name, so their values are never on a command line.
  assert.ok(!args.join(' ').includes(GITHUB_TOKEN) && !args.join(' ').includes(AGENT_TOKEN));
  assert.equal(options.env.GH_TOKEN, GITHUB_TOKEN);
  assert.equal(options.env.CLAUDE_CODE_OAUTH_TOKEN, AGENT_TOKEN);
  // No ssh-agent, no container socket, no other host path.
  assert.doesNotMatch(args.join(' '), /SSH_AUTH_SOCK|docker\.sock|podman\.sock|--privileged/);
  assert.ok(args.includes('--user') && args[args.indexOf('--user') + 1] === 'node');
});

test('the container runs the post-create step, then build headless in Claude Code, streaming its events', async () => {
  const h = harness();
  await h.go();

  const { args } = h.spawn.calls[0];
  const script = args.at(-1);
  assert.match(script, /git fetch --quiet origin && git remote set-head origin --auto/);
  assert.match(script, /npx skills install/);
  assert.match(script, /claude -p "\$FACTORY_PROMPT" --output-format stream-json --verbose --dangerously-skip-permissions/);
  const prompt = args.find((a) => a.startsWith('FACTORY_PROMPT=')).slice('FACTORY_PROMPT='.length);
  assert.match(prompt, /build/);
  assert.match(prompt, /specs\/shop\.md/);
  assert.match(prompt, /01-cart\.md/);
  assert.match(prompt, /open-pr/);
});

test("the session's transcript lands in the run folder with both tokens redacted", async () => {
  const lines = [
    JSON.stringify({ type: 'system', subtype: 'init' }),
    JSON.stringify({ type: 'assistant', text: `export GH_TOKEN=${GITHUB_TOKEN} and ${AGENT_TOKEN}` }),
    JSON.stringify({ type: 'result', result: 'opened https://github.com/acme/shop/pull/7' }),
  ];
  const h = harness({ spawn: fakeSpawn(lines) });
  const { status, out } = await h.go();

  assert.equal(status, 0);
  const transcript = join(runDir(h.top), '1', 'build.jsonl');
  const text = readFileSync(transcript, 'utf8');
  assert.equal(text.trim().split('\n').length, 3);
  assert.ok(!text.includes(GITHUB_TOKEN) && !text.includes(AGENT_TOKEN));
  assert.match(text, /\[redacted\]/);
  const log = readFileSync(join(runDir(h.top), '1', 'container.log'), 'utf8');
  assert.ok(!log.includes(GITHUB_TOKEN));
  assert.match(out, /build\.jsonl/);
});

test('the run folder ignores itself', async () => {
  const h = harness();
  await h.go();

  assert.equal(readFileSync(join(h.top, '.factory', '.gitignore'), 'utf8'), '*\n');
});

test("a batch whose container fails exits with its status and points at its transcript", async () => {
  const h = harness({ spawn: fakeSpawn([], 3) });
  const { status, err } = await h.go();

  assert.equal(status, 3);
  assert.match(err, /exited 3.*build\.jsonl/s);
});

test('every batch on the machine shares one package cache volume, readable by the container user', async () => {
  const first = harness();
  await first.go();
  const second = harness();
  await second.go();

  for (const h of [first, second]) {
    const args = h.spawn.calls[0].args;
    assert.ok(args.includes('factory-cache:/factory-cache'));
    assert.ok(args.includes('npm_config_cache=/factory-cache/npm'));
    assert.ok(args.includes('NUGET_PACKAGES=/factory-cache/nuget'));
  }
  const prepare = first.exec.calls.find((c) => c.args.includes('factory-cache:/factory-cache'));
  assert.ok(prepare, 'the cache volume is prepared');
});

test('docker serves when podman is missing', async () => {
  const h = harness({ exec: fakeExec({ missing: ['podman'] }) });
  await h.go();

  assert.equal(h.spawn.calls[0].program, 'docker');
  const build = h.exec.calls.find((c) => c.args.includes('@devcontainers/cli@0.72.0'));
  assert.ok(build.args.includes('--docker-path') && build.args[build.args.indexOf('--docker-path') + 1] === 'docker');
});

test('nothing is written into the checkout but the ignored run folder', async () => {
  const h = harness();
  await h.go();

  assert.ok(existsSync(join(runDir(h.top), '1')));
  assert.ok(!h.git.calls.some((a) => a[0] === 'config' && !a.includes('--get')), 'no git config is written in the checkout');
});
