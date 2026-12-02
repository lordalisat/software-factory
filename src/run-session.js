// A run's sessions: each a headless Claude Code session in a fresh container from the project's devcontainer, on a
// shared clone of the checkout (spec decisions 23, 24; ADR 0006). A container reaches only its own work: the
// checkout's objects read-only, its batch's folder, the shared package cache, and two tokens. What the run reads from
// a session is its stream-json events.

import { createWriteStream, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { basename, join, relative } from 'node:path';
import { readManifest } from './manifest.js';

/** The devcontainer CLI that builds the project's devcontainer, pinned. */
export const DEVCONTAINER_CLI = '@devcontainers/cli@0.72.0';

/** The container runtimes a run takes, the first installed. */
const RUNTIMES = ['podman', 'docker'];

/** What to do when no container runtime is installed. */
export const NO_RUNTIME = `no container runtime: install ${RUNTIMES.join(' or ')}`;

/**
 * The container runtime installed, the first of RUNTIMES: `{ runtime, podman }`, where `podman` says it's Podman,
 * as a `docker` that is Podman is too; undefined when there's none. `exec` has spawnSync's shape.
 */
export function containerRuntime({ exec, env }) {
  for (const runtime of RUNTIMES) {
    const { error, stdout = '' } = exec(runtime, ['--version'], { env });
    if (!error) return { runtime, podman: /podman/i.test(`${runtime} ${stdout}`) };
  }
}

/** The credentials a run needs, each with how to get it. */
const CREDENTIALS = {
  FACTORY_GITHUB_TOKEN:
    'set FACTORY_GITHUB_TOKEN to a fine-grained GitHub token for this project\'s repo only, with Contents and Pull requests read and write (https://github.com/settings/personal-access-tokens/new); it gets no admin rights, so the default branch\'s ruleset keeps merging yours',
  CLAUDE_CODE_OAUTH_TOKEN: 'set CLAUDE_CODE_OAUTH_TOKEN to the subscription token `claude setup-token` prints',
};

/** The machine's package cache volume, shared by every batch, and where each package manager finds it in a container. */
const CACHE = { volume: 'factory-cache', mount: '/factory-cache', env: { npm_config_cache: '/factory-cache/npm', NUGET_PACKAGES: '/factory-cache/nuget' } };

/**
 * What every session's container needs, once the project at `cwd` can run: the checkout at `top`, the runtime, the
 * devcontainer image and the shared cache. The box it returns names the run's containers after `run`; its `paused`
 * is set once a session hits the agent's usage limit. `{ error }`, starting with `:` and saying what to fix, when it
 * can't. `ready(project)` is called once the preconditions pass, before any container starts.
 */
export function prepare({ cwd, env, git, doctor, exec, spawn }, { top, run, ready = () => {} }) {
  // The project may sit below the checkout's root, as example/ does here: it holds the manifest and the devcontainer.
  const { problems, runtime } = preconditions(cwd, { env, doctor, exec });
  if (problems.length) return { error: `:\n${problems.map((p) => `- ${p}`).join('\n')}` };
  ready(cwd);

  const image = `factory-devcontainer-${basename(cwd).toLowerCase().replace(/[^a-z0-9_.-]/g, '-')}`;
  const built = exec('npx', ['--yes', DEVCONTAINER_CLI, 'build', '--workspace-folder', cwd, '--image-name', image, '--docker-path', runtime], { cwd, env });
  if (built.error || built.status !== 0) {
    return { error: `: the devcontainer doesn't build; fix .devcontainer/ until \`npx ${DEVCONTAINER_CLI} build --workspace-folder .\` passes\n${built.stderr ?? built.error?.code ?? ''}` };
  }

  // The cache volume starts root-owned; every container user may write it.
  const caches = Object.values(CACHE.env).join(' ');
  exec(runtime, ['run', '--rm', '--user', 'root', '-v', `${CACHE.volume}:${CACHE.mount}`, image, 'sh', '-c', `mkdir -p ${caches} && chmod 1777 ${CACHE.mount} ${caches}`], { env });

  return {
    git, exec, spawn, env, top, cwd, runtime, image, run,
    paused: undefined,
    devcontainer: readDevcontainer(cwd),
    objects: join(git(['rev-parse', '--path-format=absolute', '--git-common-dir']).trim(), 'objects'),
    secrets: { GH_TOKEN: env.FACTORY_GITHUB_TOKEN, CLAUDE_CODE_OAUTH_TOKEN: env.CLAUDE_CODE_OAUTH_TOKEN },
  };
}

/** What stops the project at `project` from running before any container starts, each naming its fix; and the runtime. */
function preconditions(project, { env, doctor, exec }) {
  const problems = Object.entries(CREDENTIALS).flatMap(([name, fix]) => (env[name] ? [] : [`${name} is missing: ${fix}`]));
  if (!readManifest(project).manifest?.agents?.includes('claude-code')) {
    problems.push('a run builds with Claude Code only: add claude-code to agents in factory.yaml');
  }
  const failing = doctor(project).filter((r) => r.status === 'fail');
  if (failing.length) {
    const lines = failing.flatMap(({ rule, problems: p }) => p.map(({ message, fix }) => `  ${rule}: ${message}\n    fix: ${fix}`));
    problems.push(`the doctor fails; fix each rule, then run factory doctor:\n${lines.join('\n')}`);
  }
  if (!existsSync(join(project, '.devcontainer', 'devcontainer.json'))) {
    problems.push('the project has no devcontainer: add .devcontainer/devcontainer.json, which restores the pinned skills');
  }
  const runtime = containerRuntime({ exec, env })?.runtime;
  if (!runtime) problems.push(NO_RUNTIME);
  return { problems, runtime };
}

/**
 * One headless Claude Code session from `prompt`, in a fresh container named `container` on a shared clone at
 * `<dir>/code`. Its event stream goes to `<dir>/<name>.jsonl` and its other output to `<dir>/<name>.log`, redacted;
 * `onEvent` gets each event. Resolves to the container's exit code.
 */
export async function session(box, { dir, name, prompt, container, onEvent }) {
  const { git, top, cwd, devcontainer, secrets } = box;
  mkdirSync(dir, { recursive: true });
  // The code: a shared clone, not a worktree, so its .git/hooks and .git/config are its own. Once the container has
  // started, nothing on the host runs git in it: a hook written there must never run outside the container.
  const code = join(dir, 'code');
  if (!existsSync(code)) {
    git(['clone', '--shared', '--quiet', top, code]);
    git(['-C', code, 'remote', 'set-url', 'origin', githubUrl(git(['remote', 'get-url', 'origin']).trim())]);
    git(['-C', code, 'config', 'credential.https://github.com.helper', '!f() { test "$1" = get && echo username=x-access-token && echo "password=$GH_TOKEN"; }; f']);
    for (const key of ['user.name', 'user.email']) {
      const value = tryGit(git, ['config', '--get', key]);
      if (value) git(['-C', code, 'config', key, value]);
    }
  }
  const user = devcontainer.remoteUser ?? devcontainer.containerUser;
  const containerArgs = [
    'run', '--rm', '--init',
    '--name', container,
    ...(user ? ['--user', user] : []),
    '-v', `${box.objects}:${box.objects}:ro`,
    '-v', `${dir}:${dir}`,
    '-v', `${CACHE.volume}:${CACHE.mount}`,
    '-w', join(code, relative(top, cwd)),
    // Secrets pass by name, so their values are never on a command line.
    ...Object.keys(secrets).flatMap((key) => ['-e', key]),
    ...Object.entries(CACHE.env).flatMap(([key, value]) => ['-e', `${key}=${value}`]),
    '-e', `FACTORY_PROMPT=${prompt}`,
    box.image, 'sh', '-c', containerScript(devcontainer.postCreateCommand),
  ];
  const child = box.spawn(box.runtime, containerArgs, { env: { ...box.env, ...secrets }, stdio: ['ignore', 'pipe', 'pipe'] });
  return capture(child, {
    stdout: join(dir, `${name}.jsonl`),
    stderr: join(dir, `${name}.log`),
    secrets: Object.values(secrets),
    onLine: (line) => {
      try {
        onEvent(JSON.parse(line));
      } catch {
        // Not an event: the transcript keeps it as it came.
      }
    },
  });
}

/** Run `work` on each of `items`, at most `size` at once. */
export async function pool(items, size, work) {
  let next = 0;
  const worker = async () => {
    while (next < items.length) await work(items[next++]);
  };
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, worker));
}

/** Stop the session running in `container`. */
export const stop = (box, container) => box.exec(box.runtime, ['stop', container], { env: box.env });

/**
 * Pause `batch` at the agent's usage `limit`, in the stage `pausedIn`: stop its container, and mark the box paused,
 * so the run starts nothing new.
 */
export function pause(box, batch, { container, limit, pausedIn }) {
  box.paused ??= limit.resets;
  batch.update('paused', { stage: 'paused', pausedIn, resets: limit.resets });
  stop(box, container);
}

/**
 * `{ resets }` when a stream-json event says the agent hit its usage limit: a rejected `rate_limit_event`, or a
 * result or assistant text saying so. `resets` is an ISO time where the event gives one, else the message's words.
 */
export function usageLimit(event) {
  if (event.type === 'rate_limit_event' && event.rate_limit_info?.status === 'rejected') {
    const at = event.rate_limit_info.resetsAt;
    return { resets: at ? new Date(at * 1000).toISOString() : 'at an unknown time' };
  }
  const texts = event.type === 'result' ? [`${event.result ?? ''}`] : event.type === 'assistant' ? (event.message?.content ?? []).map((c) => c.text ?? '') : [];
  for (const text of texts) {
    if (!/usage limit reached|hit your (usage )?limit|limit reached ∙/i.test(text)) continue;
    const epoch = text.match(/\|(\d{10})\b/)?.[1];
    if (epoch) return { resets: new Date(Number(epoch) * 1000).toISOString() };
    return { resets: text.match(/resets?(?: at)?\s+(.+?)\.?\s*$/m)?.[1] ?? 'at an unknown time' };
  }
  return undefined;
}

/** The tool calls in a stream-json event. */
export const toolUses = (event) => (event.type === 'assistant' ? (event.message?.content ?? []).filter((c) => c.type === 'tool_use') : []);

/** The text of each tool result in a stream-json event. */
export const toolResults = (event) =>
  event.type === 'user'
    ? (event.message?.content ?? [])
        .filter((c) => c.type === 'tool_result')
        .map((c) => (typeof c.content === 'string' ? c.content : (c.content ?? []).map((part) => part.text ?? '').join('\n')))
    : [];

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

/** The devcontainer.json of the project at `project`, read as JSON with comments and trailing commas. */
function readDevcontainer(project) {
  const text = readFileSync(join(project, '.devcontainer', 'devcontainer.json'), 'utf8')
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
 * Write `child`'s stdout and stderr to their files as they come, line by line, with each of `secrets` redacted, and
 * hand each stdout line to `onLine`. Resolves to its exit code.
 */
function capture(child, { stdout, stderr, secrets, onLine = () => {} }) {
  const redact = (line) => secrets.filter(Boolean).reduce((text, secret) => text.replaceAll(secret, '[redacted]'), line);
  const pipe = (stream, path, each = () => {}) => {
    const file = createWriteStream(path);
    let pending = '';
    stream.setEncoding('utf8');
    stream.on('data', (chunk) => {
      const lines = (pending + chunk).split('\n');
      pending = lines.pop();
      for (const line of lines) {
        file.write(`${redact(line)}\n`);
        each(redact(line));
      }
    });
    return new Promise((resolve) =>
      stream.on('end', () => {
        if (pending) each(redact(pending));
        file.end(pending ? redact(pending) : '', resolve);
      }),
    );
  };
  const written = [pipe(child.stdout, stdout, onLine), pipe(child.stderr, stderr)];
  const exited = new Promise((resolve) => {
    child.on('error', () => resolve(1));
    child.on('close', (code) => resolve(code ?? 1));
  });
  return Promise.all([exited, ...written]).then(([code]) => code);
}
