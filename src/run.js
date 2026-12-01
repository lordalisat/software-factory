// `factory run <spec-path> <item>…`: one batch built to a PR with no one at the keyboard (spec decisions 23, 24, 31; ADR 0006).
// It runs on the person's machine, outside any sandbox: it checks the project can run, clones the checkout, and starts
// `build` headless in Claude Code, in a fresh container from the project's devcontainer. The container reaches only
// its own work: the checkout's objects read-only, the run folder, the shared package cache, and two tokens.

import { spawn as spawnAsync, spawnSync } from 'node:child_process';
import { createWriteStream, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join, relative } from 'node:path';
import { doctor as runDoctor } from './doctor.js';
import { fail } from './fail.js';
import { gitIn } from './git.js';
import { readManifest } from './manifest.js';

const USAGE = 'usage: factory run <spec-path> <item>…  (the batch: its spec, then its tickets, issues or change)';

/** The devcontainer CLI that builds the project's devcontainer, pinned. */
const DEVCONTAINER_CLI = '@devcontainers/cli@0.72.0';

/** The credentials a run needs, each with how to get it. */
const CREDENTIALS = {
  FACTORY_GITHUB_TOKEN:
    'set FACTORY_GITHUB_TOKEN to a fine-grained GitHub token for this project\'s repo only, with Contents and Pull requests read and write (https://github.com/settings/personal-access-tokens/new); it gets no admin rights, so the default branch\'s ruleset keeps merging yours',
  CLAUDE_CODE_OAUTH_TOKEN: 'set CLAUDE_CODE_OAUTH_TOKEN to the subscription token `claude setup-token` prints',
};

/** The machine's package cache volume, shared by every batch, and where each package manager finds it in a container. */
const CACHE = { volume: 'factory-cache', mount: '/factory-cache', env: { npm_config_cache: '/factory-cache/npm', NUGET_PACKAGES: '/factory-cache/nuget' } };

/**
 * Run `factory run <args>` in the checkout at `cwd`. Resolves to the exit code: the batch container's, or 1 when a
 * precondition fails, before any container starts. `deps` replaces what reaches outside: `doctor(dir)` (the doctor's
 * results), `git(args)`, `exec` (spawnSync's shape, for the runtime and the devcontainer CLI), `spawn` (spawn's shape,
 * for the batch's container) and `now()`.
 */
export async function run(args, { cwd, env, out, err }, deps = {}) {
  const [spec, ...items] = args;
  if (!spec || !items.length || args.some((a) => a.startsWith('-'))) return fail(err, USAGE, 2);
  const {
    git = gitIn(cwd),
    doctor = (dir) => runDoctor(dir, { home: env.HOME || homedir(), git }),
    exec = (program, argv, options) => spawnSync(program, argv, { encoding: 'utf8', ...options }),
    spawn = spawnAsync,
    now = () => new Date(),
  } = deps;

  const top = git(['rev-parse', '--show-toplevel']).trim();
  // The project may sit below the checkout's root, as example/ does here: it holds the manifest and the devcontainer.
  const problems = preconditions(cwd, { env, doctor, exec });
  if (problems.length) return fail(err, `factory run can't start:\n${problems.map((p) => `- ${p}`).join('\n')}`);

  const runtime = ['podman', 'docker'].find((program) => !exec(program, ['--version'], { env }).error);
  const image = `factory-devcontainer-${basename(cwd).toLowerCase().replace(/[^a-z0-9_.-]/g, '-')}`;
  const built = exec('npx', ['--yes', DEVCONTAINER_CLI, 'build', '--workspace-folder', cwd, '--image-name', image, '--docker-path', runtime], { cwd, env });
  if (built.error || built.status !== 0) {
    return fail(err, `factory run can't start: the devcontainer doesn't build; fix .devcontainer/ until \`npx ${DEVCONTAINER_CLI} build --workspace-folder .\` passes\n${built.stderr ?? built.error?.code ?? ''}`);
  }
  const devcontainer = readDevcontainer(cwd);
  const user = devcontainer.remoteUser ?? devcontainer.containerUser;

  // The run folder, ignored like every folder under .factory/.
  const runDir = join(top, '.factory', 'runs', now().toISOString().slice(0, 19).replaceAll(':', '-'));
  const batchDir = join(runDir, '1');
  mkdirSync(batchDir, { recursive: true });
  writeFileSync(join(top, '.factory', '.gitignore'), '*\n');

  // The batch's code: a shared clone, not a worktree, so its .git/hooks and .git/config are its own. Once the container
  // has started, nothing on the host runs git in it: a hook written there must never run outside the container.
  const code = join(batchDir, 'code');
  const objects = join(git(['rev-parse', '--path-format=absolute', '--git-common-dir']).trim(), 'objects');
  git(['clone', '--shared', '--quiet', top, code]);
  git(['-C', code, 'remote', 'set-url', 'origin', githubUrl(git(['remote', 'get-url', 'origin']).trim())]);
  git(['-C', code, 'config', 'credential.https://github.com.helper', '!f() { test "$1" = get && echo username=x-access-token && echo "password=$GH_TOKEN"; }; f']);
  for (const key of ['user.name', 'user.email']) {
    const value = tryGit(git, ['config', '--get', key]);
    if (value) git(['-C', code, 'config', key, value]);
  }

  // The cache volume starts root-owned; every container user may write it.
  const caches = Object.values(CACHE.env).join(' ');
  exec(runtime, ['run', '--rm', '--user', 'root', '-v', `${CACHE.volume}:${CACHE.mount}`, image, 'sh', '-c', `mkdir -p ${caches} && chmod 1777 ${CACHE.mount} ${caches}`], { env });

  const secrets = { GH_TOKEN: env.FACTORY_GITHUB_TOKEN, CLAUDE_CODE_OAUTH_TOKEN: env.CLAUDE_CODE_OAUTH_TOKEN };
  const containerArgs = [
    'run', '--rm', '--init',
    '--name', `factory-${basename(runDir)}-1`.toLowerCase(),
    ...(user ? ['--user', user] : []),
    '-v', `${objects}:${objects}:ro`,
    '-v', `${runDir}:${runDir}`,
    '-v', `${CACHE.volume}:${CACHE.mount}`,
    '-w', join(code, relative(top, cwd)),
    // Secrets pass by name, so their values are never on a command line.
    ...Object.keys(secrets).flatMap((name) => ['-e', name]),
    ...Object.entries(CACHE.env).flatMap(([name, value]) => ['-e', `${name}=${value}`]),
    '-e', `FACTORY_PROMPT=${prompt(spec, items)}`,
    image, 'sh', '-c', containerScript(devcontainer.postCreateCommand),
  ];
  const transcript = join(batchDir, 'build.jsonl');
  out(`batch 1: building in ${runtime}; its transcript: ${transcript}\n`);
  const status = await capture(spawn(runtime, containerArgs, { env: { ...env, ...secrets }, stdio: ['ignore', 'pipe', 'pipe'] }), {
    stdout: transcript,
    stderr: join(batchDir, 'container.log'),
    secrets: Object.values(secrets),
  });
  if (status !== 0) return fail(err, `batch 1 exited ${status}; read its transcript, ${transcript}, and ${join(batchDir, 'container.log')}`, status);
  out('batch 1: done\n');
  return 0;
}

/** What stops a run before any container starts, each naming its fix. */
function preconditions(top, { env, doctor, exec }) {
  const problems = Object.entries(CREDENTIALS).flatMap(([name, fix]) => (env[name] ? [] : [`${name} is missing: ${fix}`]));
  if (!readManifest(top).manifest?.agents?.includes('claude-code')) {
    problems.push('a run builds with Claude Code only: add claude-code to agents in factory.yaml');
  }
  const failing = doctor(top).filter((r) => r.status === 'fail');
  if (failing.length) {
    const lines = failing.flatMap(({ rule, problems: p }) => p.map(({ message, fix }) => `  ${rule}: ${message}\n    fix: ${fix}`));
    problems.push(`the doctor fails; fix each rule, then run factory doctor:\n${lines.join('\n')}`);
  }
  if (!existsSync(join(top, '.devcontainer', 'devcontainer.json'))) {
    problems.push('the project has no devcontainer: add .devcontainer/devcontainer.json, which restores the pinned skills');
  }
  if (['podman', 'docker'].every((program) => exec(program, ['--version'], { env }).error)) {
    problems.push('no container runtime: install podman or docker');
  }
  return problems;
}

/** The prompt the batch's session starts from: build, handed this batch, with no person to ask. */
const prompt = (spec, items) => `Run the build skill, handed this batch. The person agreed to it, and isn't at the keyboard.

- Spec: ${spec}
- Batch: ${items.join(', ')}

Take it through build's steps, and finish with open-pr. Nobody can answer a question: when you need the person, stop and end with the question.
`;

/** The container's script: fetch from GitHub, the devcontainer's post-create step, its output kept out of the event stream, then `build` headless. */
function containerScript(postCreate) {
  const claude = 'claude -p "$FACTORY_PROMPT" --output-format stream-json --verbose --dangerously-skip-permissions';
  return [
    'set -e',
    // The clone's origin/* are the checkout's branches until it fetches: build compares against GitHub's default branch.
    '{ git fetch --quiet origin && git remote set-head origin --auto; } >&2',
    ...(postCreate ? [`{ ${shellCommand(postCreate)}; } >&2`] : []),
    `if command -v claude >/dev/null; then exec ${claude}; else exec npx --yes @anthropic-ai/claude-code ${claude.slice('claude '.length)}; fi`,
  ].join('\n');
}

/** A devcontainer lifecycle command (a string, an argv list, or named commands) as one shell command. */
function shellCommand(command) {
  if (typeof command === 'string') return command;
  if (Array.isArray(command)) return command.map((a) => `'${a.replaceAll("'", "'\\''")}'`).join(' ');
  return Object.values(command).map(shellCommand).join(' && ');
}

/** The project's devcontainer.json, read as JSON with comments and trailing commas. */
function readDevcontainer(top) {
  const text = readFileSync(join(top, '.devcontainer', 'devcontainer.json'), 'utf8')
    .replace(/("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (match, string) => string ?? '')
    .replace(/,(\s*[}\]])/g, '$1');
  return JSON.parse(text);
}

/** `origin`, a GitHub remote in any form, as its https URL: the container has no ssh-agent. */
const githubUrl = (origin) => {
  const path = origin.match(/github\.com[:/](.+?)(?:\.git)?\/?$/)?.[1];
  return path ? `https://github.com/${path}.git` : origin;
};

function tryGit(git, args) {
  try {
    return git(args).trim();
  } catch {
    return undefined;
  }
}

/**
 * Write `child`'s stdout and stderr to their files as they come, line by line, with each of `secrets` redacted.
 * Resolves to its exit code.
 */
function capture(child, { stdout, stderr, secrets }) {
  const redact = (line) => secrets.filter(Boolean).reduce((text, secret) => text.replaceAll(secret, '[redacted]'), line);
  const pipe = (stream, path) => {
    const file = createWriteStream(path);
    let pending = '';
    stream.setEncoding('utf8');
    stream.on('data', (chunk) => {
      const lines = (pending + chunk).split('\n');
      pending = lines.pop();
      for (const line of lines) file.write(`${redact(line)}\n`);
    });
    return new Promise((resolve) => stream.on('end', () => file.end(pending ? redact(pending) : '', resolve)));
  };
  const written = [pipe(child.stdout, stdout), pipe(child.stderr, stderr)];
  const exited = new Promise((resolve) => {
    child.on('error', () => resolve(1));
    child.on('close', (code) => resolve(code ?? 1));
  });
  return Promise.all([exited, ...written]).then(([code]) => code);
}
