// `factory run <spec-path> [<item>…]`: batches built to PRs with no one at the keyboard (spec decisions 23-25, 31; ADR 0006).
// It runs on the person's machine, outside any sandbox: it checks the project can run, asks the pack's next-batch role
// for the run's plan, has the person approve it once, then builds each batch headless in Claude Code, a few at a time,
// each in a fresh container from the project's devcontainer. A container reaches only its own work: the checkout's
// objects read-only, its batch's folder, the shared package cache, and two tokens. Run state lives in the run folder,
// derived from each session's event stream: the agent never writes it.

import { spawn as spawnAsync, spawnSync } from 'node:child_process';
import { appendFileSync, createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join, relative } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { doctor as runDoctor } from './doctor.js';
import { fail } from './fail.js';
import { gitIn } from './git.js';
import { readManifest } from './manifest.js';

const USAGE = `usage: factory run <spec-path> [<item>…] [--parallel N]
  with only a spec, the pack's next-batch role plans the run and you approve it once;
  with items, they are the one batch to build (its tickets, issues or change)`;

/** The devcontainer CLI that builds the project's devcontainer, pinned. */
const DEVCONTAINER_CLI = '@devcontainers/cli@0.72.0';

/** Batches building at once, unless `--parallel` says otherwise. */
const PARALLEL = 2;

/** Before-PR cycles a batch gets to come out clean before it's blocked (decision 25). */
const CYCLES = 5;

/** The most batches a plan holds: a guard against a role that never says none. */
const MAX_BATCHES = 20;

/** The credentials a run needs, each with how to get it. */
const CREDENTIALS = {
  FACTORY_GITHUB_TOKEN:
    'set FACTORY_GITHUB_TOKEN to a fine-grained GitHub token for this project\'s repo only, with Contents and Pull requests read and write (https://github.com/settings/personal-access-tokens/new); it gets no admin rights, so the default branch\'s ruleset keeps merging yours',
  CLAUDE_CODE_OAUTH_TOKEN: 'set CLAUDE_CODE_OAUTH_TOKEN to the subscription token `claude setup-token` prints',
};

/** The machine's package cache volume, shared by every batch, and where each package manager finds it in a container. */
const CACHE = { volume: 'factory-cache', mount: '/factory-cache', env: { npm_config_cache: '/factory-cache/npm', NUGET_PACKAGES: '/factory-cache/nuget' } };

/** `factory run`'s arguments, or undefined when they aren't its usage. */
function parseArgs(args) {
  const positional = [];
  let parallel = PARALLEL;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--parallel') {
      parallel = Number(args[++i]);
      if (!Number.isInteger(parallel) || parallel < 1) return undefined;
    } else if (args[i].startsWith('-')) return undefined;
    else positional.push(args[i]);
  }
  const [spec, ...items] = positional;
  return spec ? { spec, items, parallel } : undefined;
}

/** Ask the person `question` on the terminal; an empty answer when stdin closes first. */
async function askTerminal(question) {
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return await Promise.race([terminal.question(question), new Promise((resolve) => terminal.once('close', () => resolve('')))]);
  } finally {
    terminal.close();
  }
}

/**
 * Run `factory run <args>` in the checkout at `cwd`. Resolves to the exit code: 0 when every batch is done, 1 when
 * one is blocked or failed, or when a precondition fails or the plan isn't approved, before any batch starts.
 * `deps` replaces what reaches outside: `doctor(dir)` (the doctor's results), `git(args)`, `exec` (spawnSync's shape,
 * for the runtime and the devcontainer CLI), `spawn` (spawn's shape, for the containers), `ask(question)` (the
 * person's answer) and `now()`.
 */
export async function run(args, { cwd, env, out, err }, deps = {}) {
  const parsed = parseArgs(args);
  if (!parsed) return fail(err, USAGE, 2);
  const { spec, items, parallel } = parsed;
  const {
    git = gitIn(cwd),
    doctor = (dir) => runDoctor(dir, { home: env.HOME || homedir(), git }),
    exec = (program, argv, options) => spawnSync(program, argv, { encoding: 'utf8', ...options }),
    spawn = spawnAsync,
    ask = askTerminal,
    now = () => new Date(),
  } = deps;

  const box = prepare({ cwd, env, git, doctor, exec, spawn });
  if (box.error) return fail(err, `factory run can't start${box.error}`);

  // The run folder, ignored like every folder under .factory/.
  const runDir = join(box.top, '.factory', 'runs', now().toISOString().slice(0, 19).replaceAll(':', '-'));
  mkdirSync(runDir, { recursive: true });
  writeFileSync(join(box.top, '.factory', '.gitignore'), '*\n');
  box.run = basename(runDir);

  // The plan: the batch handed on the command line, which whoever typed it agreed to, or the next-batch role's, approved once.
  let batches = [{ items, description: 'the batch handed to factory run' }];
  if (!items.length) {
    const planned = await plan(box, { spec, dir: join(runDir, 'plan'), out });
    if (planned.error) return fail(err, planned.error);
    batches = planned.batches;
    if (!batches.length) {
      out(`nothing to build: ${planned.reason}\n`);
      return 0;
    }
    out(`the run's plan, for ${spec}:\n${batches.map((b, i) => `${i + 1}. ${b.description}\n${b.items.map((item) => `   - ${item}`).join('\n')}`).join('\n')}\n`);
    const answer = await ask(`approve this plan? its ${batches.length} batch(es) then build without asking, ${parallel} at a time [y/N] `);
    if (!/^y(es)?$/i.test(answer.trim())) return fail(err, 'the plan was not approved; nothing built');
  }
  writeFileSync(join(runDir, 'plan.json'), `${JSON.stringify({ spec, parallel, batches }, null, 2)}\n`);

  const states = batches.map((batch, i) => queue(join(runDir, `${i + 1}`), { place: i + 1, of: batches.length, spec, ...batch }));
  await pool(states, parallel, (state) => buildBatch(box, state, { out, err }));

  const unfinished = states.filter((s) => s.get().stage !== 'done');
  return unfinished.length ? 1 : 0;
}

const ANSWER_USAGE = `usage: factory answer <batch> [<answer>…]
  <batch> is <run>/<place>, as the run reported it, or a place in the latest run;
  without an answer, it shows the question and asks you for one`;

/**
 * Run `factory answer <batch> [<answer>…]` in the checkout at `cwd`: resume a batch blocked on a question in a fresh
 * container, from its code as it was left, its journal, and the answer. Resolves to 0 when the batch is done, else 1.
 * `deps` as for `run`.
 */
export async function answer(args, { cwd, env, out, err }, deps = {}) {
  const [which, ...words] = args;
  if (!which || which.startsWith('-')) return fail(err, ANSWER_USAGE, 2);
  const {
    git = gitIn(cwd),
    doctor = (dir) => runDoctor(dir, { home: env.HOME || homedir(), git }),
    exec = (program, argv, options) => spawnSync(program, argv, { encoding: 'utf8', ...options }),
    spawn = spawnAsync,
    ask = askTerminal,
  } = deps;

  const runs = join(git(['rev-parse', '--show-toplevel']).trim(), '.factory', 'runs');
  const [runName, place] = which.includes('/') ? which.split('/') : [(existsSync(runs) ? readdirSync(runs).sort() : []).at(-1), which];
  const dir = runName && join(runs, runName, place);
  if (!dir || !existsSync(join(dir, 'state.json'))) return fail(err, `no batch ${which}: name it as <run>/<place>, as factory run reported it, from the runs in ${runs}`);
  const batch = reopen(dir);
  const { question, stage } = batch.get();
  if (!question) return fail(err, `batch ${which} has no question waiting; it's ${stage}`);

  const reply = words.length ? words.join(' ') : (await ask(`batch ${which} asks: ${question}\nyour answer: `)).trim();
  if (!reply) return fail(err, 'no answer given; the batch stays blocked');

  const box = prepare({ cwd, env, git, doctor, exec, spawn });
  if (box.error) return fail(err, `factory answer can't resume the batch${box.error}`);
  box.run = runName;

  const state = batch.get();
  const name = `answer-${(state.answers ?? 0) + 1}`;
  const prompt = answerPrompt(state, { dir, question, answer: reply });
  batch.update('answered', { stage: state.stopped ?? 'building', question: undefined, answers: (state.answers ?? 0) + 1, answer: reply });
  await buildBatch(box, batch, { out, err, name, prompt });
  return batch.get().stage === 'done' ? 0 : 1;
}

/**
 * What every batch's container needs, once the project can run: the checkout, the runtime, the devcontainer image and
 * the shared cache. `{ error }`, starting with `:` and saying what to fix, when it can't.
 */
function prepare({ cwd, env, git, doctor, exec, spawn }) {
  const top = git(['rev-parse', '--show-toplevel']).trim();
  // The project may sit below the checkout's root, as example/ does here: it holds the manifest and the devcontainer.
  const problems = preconditions(cwd, { env, doctor, exec });
  if (problems.length) return { error: `:\n${problems.map((p) => `- ${p}`).join('\n')}` };

  const runtime = ['podman', 'docker'].find((program) => !exec(program, ['--version'], { env }).error);
  const image = `factory-devcontainer-${basename(cwd).toLowerCase().replace(/[^a-z0-9_.-]/g, '-')}`;
  const built = exec('npx', ['--yes', DEVCONTAINER_CLI, 'build', '--workspace-folder', cwd, '--image-name', image, '--docker-path', runtime], { cwd, env });
  if (built.error || built.status !== 0) {
    return { error: `: the devcontainer doesn't build; fix .devcontainer/ until \`npx ${DEVCONTAINER_CLI} build --workspace-folder .\` passes\n${built.stderr ?? built.error?.code ?? ''}` };
  }

  // The cache volume starts root-owned; every container user may write it.
  const caches = Object.values(CACHE.env).join(' ');
  exec(runtime, ['run', '--rm', '--user', 'root', '-v', `${CACHE.volume}:${CACHE.mount}`, image, 'sh', '-c', `mkdir -p ${caches} && chmod 1777 ${CACHE.mount} ${caches}`], { env });

  return {
    git, exec, spawn, env, top, cwd, runtime, image,
    devcontainer: readDevcontainer(cwd),
    objects: join(git(['rev-parse', '--path-format=absolute', '--git-common-dir']).trim(), 'objects'),
    secrets: { GH_TOKEN: env.FACTORY_GITHUB_TOKEN, CLAUDE_CODE_OAUTH_TOKEN: env.CLAUDE_CODE_OAUTH_TOKEN },
  };
}

/**
 * Ask the next-batch role, each time in a fresh container, for the batch after those planned so far, until it proposes
 * none. Resolves to `{ batches, reason }`, or `{ error }` when a session fails or proposes nothing readable.
 */
async function plan(box, { spec, dir, out }) {
  const batches = [];
  for (let k = 1; k <= MAX_BATCHES; k++) {
    const planned = batches.flatMap((b) => b.items);
    const name = `next-batch-${k}`;
    out(`planning: asking the next-batch role for batch ${k}\n`);
    let last;
    const status = await session(box, { dir, name, prompt: planPrompt(spec, planned), container: `factory-${box.run}-plan-${k}`, onEvent: (event) => {
      if (event.type === 'result') last = event.result;
    } });
    const transcript = join(dir, `${name}.jsonl`);
    if (status !== 0) return { error: `the next-batch role's session exited ${status}; nothing built. Read its transcript, ${transcript}` };
    const proposal = parseProposal(last ?? '');
    if (!proposal) return { error: `the next-batch role proposed no batch in its return format; nothing built. Read its transcript, ${transcript}` };
    if (!proposal.items.length) return { batches, reason: proposal.reason };
    const again = proposal.items.filter((item) => planned.includes(item));
    if (again.length) return { batches, reason: `the role proposed ${again.join(', ')} again, which the plan already holds` };
    batches.push(proposal);
  }
  return { batches, reason: `a plan holds at most ${MAX_BATCHES} batches` };
}

/** The `batch:` list, description, and reason for none, of a next-batch proposal; undefined without a `batch:` line. */
function parseProposal(text) {
  const lines = text.split('\n');
  const at = lines.findIndex((line) => line.trim().startsWith('batch:'));
  if (at < 0) return undefined;
  const value = (key) => lines.find((line) => line.startsWith(`${key}:`))?.slice(key.length + 1).trim();
  if (/^batch:\s*none\b/.test(lines[at].trim())) {
    return { items: [], reason: value('reason') || lines[at].trim().slice('batch: none'.length).replace(/^[\s,:-]+/, '') || 'the role proposed none' };
  }
  const items = [];
  for (const line of lines.slice(at + 1)) {
    const item = line.match(/^\s*- (.+)$/)?.[1];
    if (!item) break;
    items.push(item.trim());
  }
  return { items, description: value('description') ?? items.join(', ') };
}

/** A batch's state, kept in `<dir>/state.json`, with every change appended to `<dir>/journal.jsonl`. */
function queue(dir, batch) {
  mkdirSync(dir, { recursive: true });
  const state = reopen(dir, { ...batch, stage: 'queued', cycle: 0, findings: {} });
  state.update('queued', { items: batch.items });
  return state;
}

/** The batch whose state is `state`, already in `<dir>`. */
function reopen(dir, state = JSON.parse(readFileSync(join(dir, 'state.json'), 'utf8'))) {
  const save = () => writeFileSync(join(dir, 'state.json'), `${JSON.stringify(state, null, 2)}\n`);
  const journal = (event, fields = {}) => appendFileSync(join(dir, 'journal.jsonl'), `${JSON.stringify({ at: new Date().toISOString(), event, ...fields })}\n`);
  return {
    dir,
    get: () => state,
    /** Set `fields`, save, and journal `event` with them. */
    update(event, fields = {}) {
      Object.assign(state, fields);
      save();
      journal(event, fields);
    },
  };
}

/** Run `work` on each of `items`, at most `size` at once. */
async function pool(items, size, work) {
  let next = 0;
  const worker = async () => {
    while (next < items.length) await work(items[next++]);
  };
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, worker));
}

/**
 * Build one batch: `build` headless in its own container. Its stage follows the skills the session invokes, and its
 * cycle the before-PR results it records; after five unclean cycles its container is stopped and it's blocked.
 */
async function buildBatch(box, batch, { out, err, name = 'build', prompt = buildPrompt(batch.get().spec, batch.get().items) }) {
  const { place } = batch.get();
  const container = `factory-${box.run}-${place}`.toLowerCase();
  const transcript = join(batch.dir, `${name}.jsonl`);
  if (name === 'build') batch.update('started', { stage: 'building' });
  out(`batch ${place}: building in ${box.runtime}; its transcript: ${transcript}\n`);
  let pr;
  const status = await session(box, { dir: batch.dir, name, prompt, container, onEvent: (event) => {
    const state = batch.get();
    if (state.stage === 'blocked') return;
    for (const use of toolUses(event)) {
      if (use.name === 'Skill' && use.input?.skill) batch.update('stage', { stage: use.input.skill });
    }
    for (const text of toolResults(event)) {
      const [, verdict, commit] = text.match(/before-pr: (pass|fail) recorded for ([0-9a-f]+)/) ?? [];
      if (!verdict) continue;
      const cycle = state.cycle + 1;
      batch.update('cycle', { cycle, verdict, commit, findings: { ...state.findings, [commit]: { verdict, file: `code/.factory/before-pr/${commit}.md` } } });
      const clean = Object.values(batch.get().findings).some((f) => f.verdict === 'pass');
      if (cycle >= CYCLES && !clean) {
        batch.update('blocked', { stage: 'blocked', reason: `the before-PR checkpoint wasn't clean after five cycles; the last findings: ${join(batch.dir, 'code', '.factory', 'before-pr', `${commit}.md`)}` });
        box.exec(box.runtime, ['stop', container], { env: box.env });
      }
    }
    if (event.type !== 'result') return;
    pr = `${event.result ?? ''}`.match(/https:\/\/github\.com\/\S+\/pull\/\d+/)?.[0];
    const question = `${event.result ?? ''}`.match(/^question:\s*([\s\S]+)/m)?.[1].trim();
    if (question && !pr) batch.update('blocked', { stage: 'blocked', stopped: batch.get().stage, reason: 'it asked a question', question });
  } });

  const state = batch.get();
  if (state.question) {
    return void err(`batch ${place}: blocked on a question: ${state.question}\n  answer it: factory answer ${box.run}/${place} "<your answer>"\n`);
  }
  if (state.stage === 'blocked') return void err(`batch ${place}: blocked: ${state.reason}\n`);
  if (status !== 0) {
    batch.update('failed', { stage: 'failed', status });
    return void err(`batch ${place} exited ${status}; read its transcript, ${transcript}, and ${join(batch.dir, `${name}.log`)}\n`);
  }
  batch.update('done', { stage: 'done', ...(pr ? { pr } : {}) });
  out(`batch ${place}: done${pr ? `, ${pr}` : ''}\n`);
}

/** The tool calls in a stream-json event. */
const toolUses = (event) => (event.type === 'assistant' ? (event.message?.content ?? []).filter((c) => c.type === 'tool_use') : []);

/** The text of each tool result in a stream-json event. */
const toolResults = (event) =>
  event.type === 'user'
    ? (event.message?.content ?? [])
        .filter((c) => c.type === 'tool_result')
        .map((c) => (typeof c.content === 'string' ? c.content : (c.content ?? []).map((part) => part.text ?? '').join('\n')))
    : [];

/**
 * One headless Claude Code session from `prompt`, in a fresh container on a shared clone at `<dir>/code`. Its event
 * stream goes to `<dir>/<name>.jsonl` and its other output to `<dir>/<name>.log`, redacted; `onEvent` gets each event.
 * Resolves to the container's exit code.
 */
async function session(box, { dir, name, prompt, container, onEvent }) {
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

/** The prompt a batch's session starts from: build, handed this batch, with no person to ask. */
const buildPrompt = (spec, items) => `Run the build skill, handed this batch. The person agreed to it, and isn't at the keyboard.

- Spec: ${spec}
- Batch: ${items.join(', ')}

Take it through build's steps, and finish with open-pr. Nobody can answer a question: when you need the person, stop, leave your work as it is, and end with a last line "question: " and the question. The batch waits for their answer.
`;

/** The prompt a blocked batch resumes from: build, from where it stopped, with the person's answer to its question. */
const answerPrompt = ({ spec, items, stopped, cycle }, { dir, question, answer }) => `Run the build skill, resuming this batch where it stopped. The person agreed to it, and isn't at the keyboard.

- Spec: ${spec}
- Batch: ${items.join(', ')}
- It stopped in: ${stopped ?? 'building'}, after ${cycle} before-PR cycle(s)
- Its journal: ${join(dir, 'journal.jsonl')}

Its branch and work are as it left them. Don't redo a step that's done: the journal and the branch show what is. It stopped on this question:

${question}

The person's answer: ${answer}

Go on from there through build's steps, and finish with open-pr. Nobody can answer another question: when you need the person, stop, leave your work as it is, and end with a last line "question: " and the question.
`;

/** The prompt a planning session starts from: the next-batch role, with the run's plan so far counted as built. */
const planPrompt = (spec, planned) => `Run the pack's next-batch role (\`factory roles\` names its skill) for the spec at ${spec}. You're planning an unattended run: the person approves the whole plan afterwards, and isn't at the keyboard now.
${planned.length ? `\nThe plan already holds these, so count each as resolved, and propose the batch after them:\n${planned.map((item) => `- ${item}`).join('\n')}\n` : ''}
Change nothing: no ticket, status or branch. End with the role's proposal in its return format, with a \`description:\` line, or \`batch: none\` with a \`reason:\` line.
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
