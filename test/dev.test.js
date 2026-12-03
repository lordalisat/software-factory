// `factory dev <command>…`: a command in the main checkout's devcontainer, from the main checkout or a worktree, with
// a fake git and a fake container runtime and devcontainer CLI that log each call.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dev } from '../src/dev.js';

const MAIN = '/home/me/shop';
const CLI = '@devcontainers/cli@0.72.0';

/**
 * `factory dev <args>` from `cwd`: `running` is the id of the main checkout's running container, or none;
 * `runtimes` the programs installed, each with its `--version` output.
 */
function runDev(args, { cwd = MAIN, running = '', runtimes = { docker: 'Docker version 27.3.1' }, upStatus = 0, upMessage = '', psError = '' } = {}) {
  const calls = [];
  const git = (argv) => {
    assert.deepEqual(argv, ['rev-parse', '--path-format=absolute', '--git-common-dir']);
    return `${MAIN}/.git\n`;
  };
  const exec = (program, argv, options = {}) => {
    calls.push({ program, argv, env: options.env, stdio: options.stdio });
    if (argv[0] === '--version') return program in runtimes ? { status: 0, stdout: `${runtimes[program]}\n` } : { error: { code: 'ENOENT' } };
    if (argv[0] === 'ps') return psError ? { status: 125, stdout: '', stderr: `${psError}\n` } : { status: 0, stdout: running ? `${running}\n` : '' };
    if (argv.includes('up')) {
      const failed = JSON.stringify({ outcome: 'error', message: upMessage, description: 'An error occurred setting up the container.' });
      return { status: upStatus, stdout: upStatus ? (upMessage ? `[3 ms] Start\n${failed}\n` : '') : '[2 ms] Start\n{"outcome":"success","containerId":"c0ffee","remoteUser":"vscode"}\n' };
    }
    return { status: 7 };
  };
  let err = '';
  const status = dev(args, { cwd, env: { PATH: '/bin' }, git, exec, out: () => {}, err: (s) => (err += s) });
  return { status, calls, err };
}

const execCall = (calls) => calls.find((c) => c.program === 'npx' && c.argv.includes('exec'));

test("from a worktree, it runs the command in the main checkout's running container, in the worktree's folder, naming the main checkout and the container to it", () => {
  const { status, calls } = runDev(['./check', '--one', 'x y'], { cwd: `${MAIN}/.claude/worktrees/fix`, running: 'abc123' });

  assert.equal(status, 7, "the command's exit code");
  assert.deepEqual(calls.find((c) => c.argv[0] === 'ps').argv, ['ps', '-q', '--filter', `label=devcontainer.local_folder=${MAIN}`]);
  assert.ok(!calls.some((c) => c.argv.includes('up')), 'it reuses the running container');
  const { argv, stdio } = execCall(calls);
  assert.deepEqual(argv, [
    '--yes', CLI, 'exec', '--workspace-folder', MAIN, '--container-id', 'abc123', '--docker-path', 'docker',
    '--remote-env', 'FACTORY_MAIN_CHECKOUT=/workspaces/shop', '--remote-env', 'FACTORY_CONTAINER=abc123',
    'sh', '-c', 'cd "$1" && shift && exec "$@"', 'sh', '/workspaces/shop/.claude/worktrees/fix', './check', '--one', 'x y',
  ]);
  assert.equal(stdio, 'inherit');
});

test("from the main checkout with no container running, it starts the main checkout's devcontainer, then runs in it", () => {
  const { calls } = runDev(['dotnet', 'test']);

  const up = calls.find((c) => c.argv.includes('up'));
  assert.deepEqual(up.argv, ['--yes', CLI, 'up', '--workspace-folder', MAIN, '--docker-path', 'docker']);
  assert.equal(up.env.PODMAN_USERNS, undefined);
  const { argv } = execCall(calls);
  assert.deepEqual(argv.slice(5, 7), ['--container-id', 'c0ffee']);
  assert.deepEqual(argv.slice(-3), ['/workspaces/shop', 'dotnet', 'test']);
});

test('with rootless Podman, or docker that is Podman, it maps the user and builds without BuildKit', () => {
  for (const runtimes of [{ podman: 'podman version 5.2.0' }, { docker: 'podman version 5.2.0' }]) {
    const { calls } = runDev(['ls'], { runtimes });

    const up = calls.find((c) => c.argv.includes('up'));
    assert.deepEqual(up.argv.slice(-4), ['--docker-path', Object.keys(runtimes)[0], '--buildkit', 'never']);
    assert.equal(up.env.PODMAN_USERNS, 'keep-id:uid=1000,gid=1000');
    assert.equal(up.env.PATH, '/bin');
  }
});

test("with no command, it opens the container user's login shell, bash or else sh, in the folder", () => {
  const { calls } = runDev([], { running: 'abc123' });

  assert.deepEqual(execCall(calls).argv.slice(-4), ['/workspaces/shop', 'sh', '-c', 'if command -v bash >/dev/null; then exec bash -l; else exec sh -l; fi']);
});

test("when the container runtime doesn't answer, it says so with the runtime's own error, and doesn't try to start the devcontainer", () => {
  const error = 'Cannot connect to Podman. dial unix /run/podman.sock: connect: operation not permitted';
  const { status, err, calls } = runDev(['ls'], { runtimes: { podman: 'podman version 5.2.0' }, psError: error });

  assert.equal(status, 1);
  assert.match(err, /^podman doesn't answer: Cannot connect to Podman\. dial unix \/run\/podman\.sock: connect: operation not permitted; start it/);
  assert.doesNotMatch(err, /\.devcontainer/);
  assert.ok(!calls.some((c) => c.argv.includes('up')));
});

test("when the devcontainer doesn't start, it shows the devcontainer CLI's own message", () => {
  const { err } = runDev(['ls'], { upStatus: 1, upMessage: 'Command failed: docker build -f Dockerfile' });

  assert.match(err, /the devcontainer didn't start: Command failed: docker build -f Dockerfile\. Fix \.devcontainer\/ until/);
});

test('it names the fix when there is no container runtime, the devcontainer fails to start, or the worktree is outside the main checkout', () => {
  assert.match(runDev(['ls'], { runtimes: {} }).err, /no container runtime: install podman or docker/);
  assert.match(runDev(['ls'], { upStatus: 1 }).err, /the devcontainer didn't start\. Fix \.devcontainer\/ until `npx @devcontainers\/cli@0\.72\.0 up --workspace-folder \/home\/me\/shop` passes/);
  const outside = runDev(['ls'], { cwd: '/home/me/shop-fix' });
  assert.equal(outside.status, 1);
  assert.match(outside.err, /\/home\/me\/shop-fix is outside the main checkout \/home\/me\/shop/);
  assert.ok(!outside.calls.some((c) => c.program === 'npx'));
});
