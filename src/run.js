// `factory run <spec-path> [<item>…]` and `factory run --resume`: batches built to PRs with no one at the keyboard (spec decisions 23-26, 31; ADR 0006).
// It runs on the person's machine, outside any sandbox: it checks the project can run, asks the pack's next-batch role
// for the run's plan, has the person approve it once, then builds each batch headless in Claude Code, a few at a time,
// each in a fresh container from the project's devcontainer. A container reaches only its own work: the checkout's
// objects read-only, its batch's folder, the shared package cache, and two tokens. Run state lives in the run folder,
// derived from each session's event stream: the agent never writes it. Once a batch opens its PR, the run polls it and
// starts one `babysit` pass, in a fresh container, for each new event on it, until it's merged, closed or idle.

import { spawn as spawnAsync, spawnSync } from 'node:child_process';
import { appendFileSync, createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join, relative } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { writeDigest } from './digest.js';
import { doctor as runDoctor } from './doctor.js';
import { fail } from './fail.js';
import { gitIn } from './git.js';
import { readManifest } from './manifest.js';
import { readiness } from './readiness.js';
import { thisRelease } from './release.js';

const USAGE = `usage: factory run <spec-path> [<item>…] [--parallel N]
       factory run --resume [<run>] [--parallel N]
  with only a spec, the pack's next-batch role plans the run and you approve it once;
  with items, they are the one batch to build (its tickets, issues or change);
  --resume continues a run paused at the agent's usage limit (the latest, or <run>)`;

/** The devcontainer CLI that builds the project's devcontainer, pinned. */
const DEVCONTAINER_CLI = '@devcontainers/cli@0.72.0';

/** Batches building at once, unless `--parallel` says otherwise. */
const PARALLEL = 2;

/** Before-PR cycles a batch gets to come out clean before it's blocked (decision 25). */
const CYCLES = 5;

/** How long the run waits between polls of its PRs, and how long a quiet PR takes to go idle (decision 27). */
const POLL = 5 * 60_000;
const IDLE = 60 * 60_000;

/** The most babysit passes one PR gets before it's blocked: a guard against events no pass can settle. */
const PASSES = 10;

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
  let resume = false;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--resume') resume = true;
    else if (args[i] === '--parallel') {
      parallel = Number(args[++i]);
      if (!Number.isInteger(parallel) || parallel < 1) return undefined;
    } else if (args[i].startsWith('-')) return undefined;
    else positional.push(args[i]);
  }
  if (resume) return positional.length <= 1 ? { resume, run: positional[0], parallel } : undefined;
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
 * for the runtime, the devcontainer CLI and `gh`), `spawn` (spawn's shape, for the containers), `ask(question)` (the
 * person's answer), `wait(ms)` (between polls) and `now()`.
 */
export async function run(args, { cwd, env, out, err }, deps = {}) {
  const parsed = parseArgs(args);
  if (!parsed) return fail(err, USAGE, 2);
  const { parallel } = parsed;
  let { spec, items } = parsed;
  const {
    git = gitIn(cwd),
    doctor = (dir) => runDoctor(dir, { home: env.HOME || homedir(), git }),
    exec = (program, argv, options) => spawnSync(program, argv, { encoding: 'utf8', ...options }),
    spawn = spawnAsync,
    ask = askTerminal,
    wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    now = () => new Date(),
  } = deps;

  const top = git(['rev-parse', '--show-toplevel']).trim();
  // A resumed run continues the batches a usage limit paused, and those it kept from starting.
  let resumed;
  if (parsed.resume) {
    resumed = pausedRun(join(top, '.factory', 'runs'), parsed.run);
    if (!resumed) return fail(err, `no paused run to resume${parsed.run ? ` named ${parsed.run}` : ''} under ${join(top, '.factory', 'runs')}`);
  }
  const box = prepare({ cwd, env, git, doctor, exec, spawn }, { warn: err });
  if (box.error) return fail(err, `factory run can't start${box.error}`);

  // The run folder, ignored like every folder under .factory/.
  const runDir = resumed?.dir ?? join(top, '.factory', 'runs', now().toISOString().slice(0, 19).replaceAll(':', '-'));
  mkdirSync(runDir, { recursive: true });
  writeFileSync(join(box.top, '.factory', '.gitignore'), '*\n');
  box.run = basename(runDir);
  const ended = (code) => endRun(runDir, cwd, code);
  const watching = { out, err, parallel, wait, now };

  if (resumed?.batches) {
    await pool(resumed.batches.filter((s) => ['paused', 'queued'].includes(s.get().stage)), parallel, (state) => buildBatch(box, state, { out, err }));
    await watch(box, resumed.batches, watching);
    return ended(finish(box, resumed.batches, out));
  }
  if (resumed?.planning) ({ spec, items } = { spec: resumed.planning.spec, items: [] });

  // The plan: the batch handed on the command line, which whoever typed it agreed to, or the next-batch role's, approved once.
  let batches = [{ items, description: 'the batch handed to factory run' }];
  if (!items.length) {
    const planned = await plan(box, { spec, dir: join(runDir, 'plan'), out, batches: resumed?.planning.batches ?? [] });
    if (planned.error) return ended(fail(err, planned.error));
    if (box.paused) {
      writeFileSync(join(runDir, 'planning.json'), `${JSON.stringify({ spec, batches: planned.batches }, null, 2)}\n`);
      return ended(finish(box, [], out));
    }
    batches = planned.batches;
    if (!batches.length) {
      out(`nothing to build: ${planned.reason}\n`);
      return ended(0);
    }
    out(`the run's plan, for ${spec}:\n${batches.map((b, i) => `${i + 1}. ${b.description}\n${b.items.map((item) => `   - ${item}`).join('\n')}`).join('\n')}\n`);
    const answer = await ask(`approve this plan? its ${batches.length} batch(es) then build without asking, ${parallel} at a time [y/N] `);
    if (!/^y(es)?$/i.test(answer.trim())) return ended(fail(err, 'the plan was not approved; nothing built'));
  }
  writeFileSync(join(runDir, 'plan.json'), `${JSON.stringify({ spec, parallel, batches }, null, 2)}\n`);

  const states = batches.map((batch, i) => queue(join(runDir, `${i + 1}`), { place: i + 1, of: batches.length, spec, ...batch }));
  await pool(states, parallel, (state) => buildBatch(box, state, { out, err }));
  await watch(box, states, watching);
  return ended(finish(box, states, out));
}

/** The run's exit code, 0 when every batch is done; when a usage limit paused it, it says when the limit resets. */
function finish(box, states, out) {
  const left = states.filter((s) => ['paused', 'queued'].includes(s.get().stage));
  if (box.paused) {
    const waiting = left.length ? ` ${left.length} batch(es) wait:` : '';
    out(`the agent's usage limit was reached; it resets ${box.paused}.${waiting} after then, run \`factory run --resume ${box.run}\`\n`);
  }
  return !box.paused && states.every((s) => s.get().stage === 'done') ? 0 : 1;
}

/**
 * The run under `runs` (`name`, or the latest) that a usage limit paused: `{ dir, batches }`, all its batches, when
 * one of them is paused, or `{ dir, planning }`, the plan so far, when it paused while planning.
 */
function pausedRun(runs, name) {
  const names = name ? [name] : existsSync(runs) ? readdirSync(runs).sort().reverse() : [];
  for (const run of names) {
    const dir = join(runs, run);
    if (!existsSync(join(dir, 'plan.json'))) {
      if (existsSync(join(dir, 'planning.json'))) return { dir, planning: JSON.parse(readFileSync(join(dir, 'planning.json'), 'utf8')) };
      continue;
    }
    const places = readdirSync(dir).filter((d) => /^\d+$/.test(d)).sort((a, b) => a - b);
    const batches = places.map((place) => queue(join(dir, place)));
    if (batches.some((s) => s.get().stage === 'paused')) return { dir, batches };
  }
  return undefined;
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
    wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    now = () => new Date(),
  } = deps;

  const runs = join(git(['rev-parse', '--show-toplevel']).trim(), '.factory', 'runs');
  const [runName, place] = which.includes('/') ? which.split('/') : [(existsSync(runs) ? readdirSync(runs).sort() : []).at(-1), which];
  const dir = runName && join(runs, runName, place);
  if (!dir || !existsSync(join(dir, 'state.json'))) return fail(err, `no batch ${which}: name it as <run>/<place>, as factory run reported it, from the runs in ${runs}`);
  const batch = queue(dir);
  const { question, stage } = batch.get();
  if (!question) return fail(err, `batch ${which} has no question waiting; it's ${stage}`);

  const reply = words.length ? words.join(' ') : (await ask(`batch ${which} asks: ${question}\nyour answer: `)).trim();
  if (!reply) return fail(err, 'no answer given; the batch stays blocked');

  const box = prepare({ cwd, env, git, doctor, exec, spawn });
  if (box.error) return fail(err, `factory answer can't resume the batch${box.error}`);
  box.run = runName;

  const state = batch.get();
  const answers = (state.answers ?? 0) + 1;
  if (state.stopped === 'babysit') {
    // The batch stays blocked on its question until the pass with the answer has settled it.
    batch.update('answered', { answers, answer: reply });
    const settled = await babysitPass(box, batch, { out, err, name: `answer-${answers}`, prompt: babysitPrompt(state.pr, { question, answer: reply }) });
    if (settled) batch.update('done', { stage: 'done', question: undefined });
  } else {
    batch.update('answered', { stage: state.stopped ?? 'building', question: undefined, answers, answer: reply });
    await buildBatch(box, batch, { out, err, name: `answer-${answers}`, prompt: answerPrompt(state, { dir, question, answer: reply }) });
  }
  await watch(box, [batch], { out, err, parallel: 1, wait, now });
  return endRun(join(runs, runName), cwd, finish(box, [batch], out));
}

/** When a run ends, pauses, or a resumed or answered batch ends: its digest, from the transcripts alone, with no agent. */
function endRun(runDir, cwd, code) {
  writeDigest(runDir, { roles: thisRelease().packs[readManifest(cwd).manifest?.pack]?.roles });
  return code;
}

/**
 * What every batch's container needs, once the project can run: the checkout, the runtime, the devcontainer image and
 * the shared cache. `{ error }`, starting with `:` and saying what to fix, when it can't.
 */
function prepare({ cwd, env, git, doctor, exec, spawn }, { warn } = {}) {
  const top = git(['rev-parse', '--show-toplevel']).trim();
  // The project may sit below the checkout's root, as example/ does here: it holds the manifest and the devcontainer.
  const problems = preconditions(cwd, { env, doctor, exec });
  if (problems.length) return { error: `:\n${problems.map((p) => `- ${p}`).join('\n')}` };
  if (warn) warnReadiness(cwd, warn);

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
async function plan(box, { spec, dir, out, batches: before = [] }) {
  const batches = [...before];
  for (let k = batches.length + 1; k <= MAX_BATCHES; k++) {
    const planned = batches.flatMap((b) => b.items);
    // A session the usage limit cut short keeps its transcript; the one after a resume gets its own.
    const name = existsSync(join(dir, `next-batch-${k}.jsonl`)) ? `next-batch-${k}-resumed` : `next-batch-${k}`;
    const container = `factory-${box.run}-plan-${k}`.toLowerCase();
    out(`planning: asking the next-batch role for batch ${k}\n`);
    let last;
    const status = await session(box, { dir, name, prompt: planPrompt(spec, planned), container, onEvent: (event) => {
      const limit = !box.paused && usageLimit(event);
      if (limit) {
        box.paused = limit.resets;
        box.exec(box.runtime, ['stop', container], { env: box.env });
      }
      if (event.type === 'result') last = event.result;
    } });
    const transcript = join(dir, `${name}.jsonl`);
    if (box.paused) return { batches };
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

/**
 * A batch's state, kept in `<dir>/state.json`, with every change appended to `<dir>/journal.jsonl`: a new one queued
 * from `batch`, or, without it, the one already there.
 */
function queue(dir, batch) {
  mkdirSync(dir, { recursive: true });
  const state = batch ? { ...batch, stage: 'queued', cycle: 0, findings: {} } : JSON.parse(readFileSync(join(dir, 'state.json'), 'utf8'));
  const save = () => writeFileSync(join(dir, 'state.json'), `${JSON.stringify(state, null, 2)}\n`);
  const journal = (event, fields = {}) => appendFileSync(join(dir, 'journal.jsonl'), `${JSON.stringify({ at: new Date().toISOString(), event, ...fields })}\n`);
  if (batch) {
    save();
    journal('queued', { items: batch.items });
  }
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
 * Build one batch: `build` headless in its own container, or, for a paused batch, a fresh session going on from its
 * journal. Its stage follows the skills the session invokes, and its cycle the before-PR results it records; after
 * `CYCLES` unclean cycles its container is stopped and it's blocked. At the agent's usage limit its container is stopped
 * and it's paused, which isn't a cycle, and no batch starts after it.
 */
async function buildBatch(box, batch, { out, err, name: answered, prompt: given }) {
  if (box.paused) return;
  if (batch.get().pausedIn === 'babysit' && batch.get().stage === 'paused') {
    // Its PR was open when the limit hit: watching it again finds the events its pass didn't settle.
    return void batch.update('resumed', { stage: 'done', question: undefined });
  }
  const { place, spec, items, stage: was, resumes = 0 } = batch.get();
  const container = `factory-${box.run}-${place}`.toLowerCase();
  const pausedIn = was === 'paused' ? batch.get().pausedIn : undefined;
  const name = answered ?? (was === 'paused' ? `resume-${resumes + 1}` : 'build');
  const transcript = join(batch.dir, `${name}.jsonl`);
  if (answered) {
    out(`batch ${place}: going on with the answer in ${was}, in ${box.runtime}; its transcript: ${transcript}\n`);
  } else if (was === 'paused') {
    batch.update('resumed', { stage: pausedIn, resumes: resumes + 1 });
    out(`batch ${place}: resuming in ${pausedIn}, in ${box.runtime}; its transcript: ${transcript}\n`);
  } else {
    batch.update('started', { stage: 'building' });
    out(`batch ${place}: building in ${box.runtime}; its transcript: ${transcript}\n`);
  }
  const prompt = given ?? (was === 'paused' ? resumePrompt(batch.get(), finishedStages(batch.dir)) : buildPrompt(spec, items));
  let pr;
  const status = await session(box, { dir: batch.dir, name, prompt, container, onEvent: (event) => {
    const state = batch.get();
    if (state.stage === 'blocked' || state.stage === 'paused') return;
    const limit = usageLimit(event);
    if (limit) return pause(box, batch, { container, limit, pausedIn: state.stage });
    for (const use of toolUses(event)) {
      if (use.name === 'Skill' && use.input?.skill) batch.update('stage', { stage: use.input.skill });
    }
    for (const text of toolResults(event)) {
      const [, verdict, commit] = text.match(/before-pr: (pass|fail) recorded for ([0-9a-f]+)/) ?? [];
      // A commit checked before (a resumed session re-recording it) is no new cycle.
      if (!verdict || state.findings[commit]) continue;
      const cycle = state.cycle + 1;
      batch.update('cycle', { cycle, verdict, commit, findings: { ...state.findings, [commit]: { verdict, file: `code/.factory/before-pr/${commit}.md` } } });
      const clean = Object.values(batch.get().findings).some((f) => f.verdict === 'pass');
      if (cycle >= CYCLES && !clean) {
        batch.update('blocked', { stage: 'blocked', reason: `the before-PR checkpoint wasn't clean after ${CYCLES} cycles; the last findings: ${join(batch.dir, 'code', '.factory', 'before-pr', `${commit}.md`)}` });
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
  if (state.stage === 'paused') return void out(`batch ${place}: paused at the agent's usage limit, which resets ${state.resets}\n`);
  if (status !== 0) {
    batch.update('failed', { stage: 'failed', status });
    return void err(`batch ${place} exited ${status}; read its transcript, ${transcript}, and ${join(batch.dir, `${name}.log`)}\n`);
  }
  batch.update('done', { stage: 'done', ...(pr ? { pr } : {}) });
  out(`batch ${place}: done${pr ? `, ${pr}` : ''}\n`);
}

/** Pause `batch` at the agent's usage limit: stop its container, and start nothing new in the run. */
function pause(box, batch, { container, limit, pausedIn }) {
  box.paused ??= limit.resets;
  batch.update('paused', { stage: 'paused', pausedIn, resets: limit.resets });
  box.exec(box.runtime, ['stop', container], { env: box.env });
}

/**
 * Watch the PRs of `batches` that are done and still open: poll each, every few minutes, and start one babysit pass for
 * each PR with an event no pass has seen yet, `parallel` at once. A PR stops being watched when it's merged, closed or
 * idle, when its pass blocks on a question, or when it can't be polled. No container runs between events.
 */
async function watch(box, batches, { out, err, parallel, wait, now }) {
  const open = () => batches.filter((b) => b.get().stage === 'done' && b.get().pr && !b.get().ended);
  // After a usage limit, the run starts no pass and stops polling: `factory run --resume` watches the PRs again.
  for (let watched = open(); watched.length && !box.paused; watched = open()) {
    const due = [];
    for (const batch of watched) {
      const { place, pr, seen = [] } = batch.get();
      let polled;
      try {
        polled = pollPr(box, pr);
      } catch (error) {
        batch.update('ended', { ended: 'unwatched', reason: error.message });
        err(`batch ${place}: can't poll ${pr}, so it's no longer babysat: ${error.message}\n`);
        continue;
      }
      const events = polled.events.filter((e) => !seen.includes(e.key));
      if (polled.state !== 'open' || (!events.length && now() - Date.parse(polled.updatedAt) >= IDLE)) {
        const ended = polled.state === 'open' ? 'idle' : polled.state;
        batch.update('ended', { ended });
        out(`batch ${place}: ${pr} is ${ended}\n`);
      } else if (events.length) due.push({ batch, events });
    }
    await pool(due, parallel, ({ batch, events }) => babysitPass(box, batch, { out, err, events }));
    if (open().length && !box.paused) await wait(POLL);
  }
}

/**
 * What a PR shows now, through `gh` with the run's GitHub token: `{ state }` once it's merged or closed, else
 * `{ state: 'open', updatedAt, events }`, each event `{ key, what }`: a failing check on its head, the branch behind its
 * base, or a comment, inline comment or review not yet marked handled by babysit. Throws when `gh` fails.
 */
function pollPr({ exec, env, secrets }, url) {
  const [, repo, number] = url.match(/github\.com\/([^/]+\/[^/]+)\/pull\/(\d+)/);
  const gh = (args) => {
    const done = exec('gh', args, { env: { ...env, GH_TOKEN: secrets.GH_TOKEN } });
    if (done.error || done.status !== 0) throw new Error(`gh ${args.slice(0, 2).join(' ')} failed: ${done.stderr?.trim() || done.error?.code || `exit ${done.status}`}`);
    return done.stdout;
  };
  const view = JSON.parse(gh(['pr', 'view', url, '--json', 'state,headRefOid,baseRefName,updatedAt,statusCheckRollup']));
  if (view.state !== 'OPEN') return { state: view.state.toLowerCase(), events: [] };
  const head = view.headRefOid;
  const events = (view.statusCheckRollup ?? [])
    .map((c) => (c.__typename === 'StatusContext' ? { name: c.context, result: c.state } : { name: [c.workflowName, c.name].filter(Boolean).join(' / '), result: c.conclusion }))
    .filter((c) => FAILED.has(c.result))
    .map((c) => ({ key: `check:${head}:${c.name}`, what: `the check ${c.name} fails on ${head}` }));
  const behind = Number(gh(['api', `repos/${repo}/compare/${view.baseRefName}...${head}`, '--jq', '.behind_by']).trim());
  if (behind > 0) events.push({ key: `behind:${head}`, what: `the branch is ${behind} commit(s) behind ${view.baseRefName}` });
  // babysit's own replies carry a mark, and a review without words (an approval) has nothing to handle.
  const unhandled = '.[] | select(.state != "DISMISSED" and (.body // "") != "" and ((.body // "") | contains("<!-- babysit handled:") | not)) | .id';
  for (const [kind, path] of [['comment', `issues/${number}/comments`], ['review-comment', `pulls/${number}/comments`], ['review', `pulls/${number}/reviews`]]) {
    for (const id of gh(['api', '--paginate', `repos/${repo}/${path}`, '--jq', unhandled]).split('\n').filter(Boolean)) {
      events.push({ key: `${kind}/${id}`, what: `a new ${kind.replace('-', ' ')}, ${kind}/${id}` });
    }
  }
  return { state: 'open', updatedAt: view.updatedAt, events };
}

/** The check results that fail, as `gh pr view`'s status check rollup names them. */
const FAILED = new Set(['FAILURE', 'ERROR', 'TIMED_OUT', 'CANCELLED', 'ACTION_REQUIRED', 'STARTUP_FAILURE']);

/**
 * One `babysit` pass over a batch's PR in a fresh container on its clone, for `events`, or from an answer's `prompt`.
 * Once the pass ends, its events are seen. A pass whose report asks the person something blocks the batch with the
 * question; so does a PR that took its last allowed pass. At the usage limit the batch pauses, its events unseen.
 * Resolves to whether the pass settled the PR's events.
 */
async function babysitPass(box, batch, { out, err, events = [], name: given, prompt: answered }) {
  if (box.paused) return false;
  const { place, pr, passes = 0, seen = [] } = batch.get();
  if (passes >= PASSES) {
    batch.update('blocked', { stage: 'blocked', reason: `${pr} had ${PASSES} babysit passes and still has events: ${events.map((e) => e.what).join('; ')}` });
    err(`batch ${place}: blocked: ${batch.get().reason}\n`);
    return false;
  }
  const name = given ?? `babysit-${passes + 1}`;
  const transcript = join(batch.dir, `${name}.jsonl`);
  const container = `factory-${box.run}-${place}-${name}`.toLowerCase();
  batch.update('babysitting', { passes: passes + 1, events: events.map((e) => e.what) });
  out(`batch ${place}: babysitting ${pr} (${events.length ? events.map((e) => e.what).join('; ') : 'with the answer'}) in ${box.runtime}; its transcript: ${transcript}\n`);
  let report = '';
  const status = await session(box, { dir: batch.dir, name, prompt: answered ?? babysitPrompt(pr, { events }), container, onEvent: (event) => {
    if (batch.get().stage === 'paused') return;
    const limit = usageLimit(event);
    if (limit) return pause(box, batch, { container, limit, pausedIn: 'babysit' });
    if (event.type === 'result') report = `${event.result ?? ''}`;
  } });
  if (batch.get().stage === 'paused') {
    out(`batch ${place}: its babysit pass paused at the agent's usage limit, which resets ${batch.get().resets}\n`);
    return false;
  }
  const handled = { seen: [...seen, ...events.map((e) => e.key)] };
  const asks = report.match(/^asks:\s*(.+)$/m)?.[1].trim();
  if (asks && !/^none\b/i.test(asks)) {
    batch.update('blocked', { ...handled, stage: 'blocked', stopped: 'babysit', reason: 'its babysit pass asked a question', question: asks });
    err(`batch ${place}: blocked on a question on ${pr}: ${asks}\n  answer it: factory answer ${box.run}/${place} "<your answer>"\n`);
    return false;
  }
  if (status !== 0) {
    err(`batch ${place}: the babysit pass exited ${status}; read its transcript, ${transcript}\n`);
    return false;
  }
  batch.update('babysat', { ...handled, report });
  return true;
}

/**
 * `{ resets }` when a stream-json event says the agent hit its usage limit: a rejected `rate_limit_event`, or a
 * result or assistant text saying so. `resets` is an ISO time where the event gives one, else the message's words.
 */
function usageLimit(event) {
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

/** The stages a batch's journal shows it went through and left, in order: each skill but the one it was last in. */
function finishedStages(dir) {
  const stages = readFileSync(join(dir, 'journal.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
    .filter((e) => e.event === 'stage')
    .map((e) => e.stage);
  return [...new Set(stages.slice(0, -1))];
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

/** Print readiness's findings as warnings: they never stop a run (decision 23). `--quick`, so it runs no command. */
function warnReadiness(dir, warn) {
  const { findings } = readiness(dir, { quick: true });
  if (!findings.length) return;
  warn(`readiness: ${findings.length} finding(s), as warnings; the run goes on (factory readiness tells more):\n${findings.map(({ message, fix }) => `- ${message}; fix: ${fix}`).join('\n')}\n`);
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

/** The prompt a babysit pass starts from: one pass over the PR, for its new events, or with the person's answer. */
const babysitPrompt = (pr, { events = [], question, answer }) => `Run the babysit skill for one pass over ${pr}. The person isn't at the keyboard: make one pass, report, and exit.
${events.length ? `\nWhat's new on it:\n${events.map((e) => `- ${e.what}`).join('\n')}\n` : ''}${question ? `\nAn earlier pass asked the person: ${question}\n\nThe person's answer: ${answer}\n` : ''}
Never force-push: a branch behind its base gets the base merged in. When a comment questions the design, the spec or the scope, or you disagree with it, push nothing in this pass: end with the report, the question under \`asks:\`.
`;

/** The prompt a paused batch's fresh session starts from: build, going on from where its journal says it stopped. */
const resumePrompt = ({ spec, items, pausedIn, findings }, finished) => `Run the build skill, handed this batch, going on from where it paused at the agent's usage limit. The person agreed to it, and isn't at the keyboard.

- Spec: ${spec}
- Batch: ${items.join(', ')}
- Stages finished: ${finished.length ? finished.join(', ') : 'none'}
- It paused in: ${pausedIn}
${Object.keys(findings).length ? `- Before-PR results so far: ${Object.entries(findings).map(([commit, f]) => `${commit} ${f.verdict} (${f.file})`).join(', ')}\n` : ''}
The code is as the session left it: its branch, commits and working tree. Don't redo a finished stage: pick up ${pausedIn} where the working tree shows it got to, then take the batch through build's remaining steps, and finish with open-pr. Nobody can answer a question: when you need the person, stop and end with the question.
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
