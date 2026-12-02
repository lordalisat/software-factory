// `factory run <spec-path> [<item>…]` and `factory run --resume`: batches built to PRs with no one at the keyboard (spec decisions 23-26, 31; ADR 0006).
// It runs on the person's machine, outside any sandbox: it checks the project can run, asks the pack's next-batch role
// for the run's plan, has the person approve it once, then builds each batch headless in Claude Code, a few at a time,
// each in a fresh container from the project's devcontainer (run-session.js). Run state lives in the run folder
// (run-state.js), derived from each session's event stream: the agent never writes it. Once a batch opens its PR, the
// run babysits it in short passes (run-babysit.js). `factory answer` resumes a batch blocked on a question.

import { spawn as spawnAsync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { writeDigest } from './digest.js';
import { doctor as runDoctor } from './doctor.js';
import { fail } from './fail.js';
import { gitIn } from './git.js';
import { readiness } from './readiness.js';
import { thisRelease } from './release.js';
import { packRoles } from './roles.js';
import { babysitPass, watch } from './run-babysit.js';
import { answerPrompt, babysitPrompt, buildPrompt, planPrompt, resumePrompt } from './run-prompts.js';
import { pause, pool, prepare, session, stop, toolResults, toolUses, usageLimit } from './run-session.js';
import { done, finishedStages, latestRun, pausedRun, queue, runName, runsIn, waiting } from './run-state.js';

const USAGE = `usage: factory run <spec-path> [<item>…] [--parallel N]
       factory run --resume [<run>] [--parallel N]
  with only a spec, the pack's next-batch role plans the run and you approve it once;
  with items, they are the one batch to build (its tickets, issues or change);
  --resume continues a run paused at the agent's usage limit (the latest, or <run>)`;

/** Batches building at once, unless `--parallel` says otherwise. */
const PARALLEL = 2;

/** Before-PR cycles a batch gets to come out clean before it's blocked (decision 25). */
const CYCLES = 5;

/** The most batches a plan holds: a guard against a role that never says none. */
const MAX_BATCHES = 20;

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
 * `io` with what `run` and `answer` reach outside through, each defaulting to the real one: `git(args)`,
 * `doctor(dir)` (the doctor's results), `exec` (spawnSync's shape, for the runtime, the devcontainer CLI and `gh`),
 * `spawn` (spawn's shape, for the containers), `ask(question)` (the person's answer), `wait(ms)` (between polls),
 * `now()` and `release` (release.js).
 */
function withDefaults({ cwd, env, git = gitIn(cwd), release = thisRelease(), ...io }) {
  return {
    doctor: (dir) => runDoctor(dir, { home: env.HOME || homedir(), git, release }),
    exec: (program, argv, options) => spawnSync(program, argv, { encoding: 'utf8', ...options }),
    spawn: spawnAsync,
    ask: askTerminal,
    wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    now: () => new Date(),
    ...io,
    cwd,
    env,
    git,
    release,
  };
}

/**
 * Run `factory run <args>` in the checkout at `cwd`. Resolves to the exit code: 0 when every batch is done, 1 when
 * one is blocked, failed or paused, or when a precondition fails or the plan isn't approved, before any batch starts.
 * `io` may replace what reaches outside, as `withDefaults` lists.
 */
export async function run(args, given) {
  const io = withDefaults(given);
  const { git, out, err, ask, now } = io;
  const parsed = parseArgs(args);
  if (!parsed) return fail(err, USAGE, 2);
  const { parallel } = parsed;

  const top = git(['rev-parse', '--show-toplevel']).trim();
  const runs = runsIn(top);
  // A resumed run continues the batches a usage limit paused and those it kept from starting, or the plan it paused in.
  let resumed;
  if (parsed.resume) {
    resumed = pausedRun(runs, parsed.run, { now });
    if (!resumed) return fail(err, `no paused run to resume${parsed.run ? ` named ${parsed.run}` : ''} under ${runs}`);
  }
  // The run folder, ignored like every folder under .factory/.
  const runDir = resumed?.dir ?? join(runs, runName(now()));
  const box = prepare(io, { top, run: basename(runDir), ready: (project) => warnReadiness(project, err) });
  if (box.error) return fail(err, `factory run can't start${box.error}`);
  mkdirSync(runDir, { recursive: true });
  writeFileSync(join(top, '.factory', '.gitignore'), '*\n');
  const ended = (code) => endRun(runDir, io, code);
  const building = (batch) => buildBatch(box, batch, io);
  const watching = { ...io, parallel };

  if (resumed?.batches) {
    await pool(resumed.batches.filter(waiting), parallel, building);
    await watch(box, resumed.batches, watching);
    return ended(finish(box, resumed.batches, out));
  }

  // The plan: the batch handed on the command line, which whoever typed it agreed to, or the next-batch role's, approved once.
  const spec = resumed?.planning.spec ?? parsed.spec;
  const items = resumed ? [] : parsed.items;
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

  const states = batches.map((batch, i) => queue(join(runDir, `${i + 1}`), { batch: { place: i + 1, of: batches.length, spec, ...batch }, now }));
  await pool(states, parallel, building);
  await watch(box, states, watching);
  return ended(finish(box, states, out));
}

/** The run's exit code, 0 when every batch is done; when a usage limit paused it, it says when the limit resets. */
function finish(box, states, out) {
  if (box.paused) {
    const left = states.filter(waiting).length;
    out(`the agent's usage limit was reached; it resets ${box.paused}.${left ? ` ${left} batch(es) wait:` : ''} after then, run \`factory run --resume ${box.run}\`\n`);
  }
  return !box.paused && states.every(done) ? 0 : 1;
}

/** Print readiness's findings as warnings: they never stop a run (decision 23). `--quick`, so it runs no command. */
function warnReadiness(project, warn) {
  const { findings } = readiness(project, { quick: true });
  if (!findings.length) return;
  warn(`readiness: ${findings.length} finding(s), as warnings; the run goes on (factory readiness tells more):\n${findings.map(({ message, fix }) => `- ${message}; fix: ${fix}`).join('\n')}\n`);
}

const ANSWER_USAGE = `usage: factory answer <batch> [<answer>…]
  <batch> is <run>/<place>, as the run reported it, or a place in the latest run;
  without an answer, it shows the question and asks you for one`;

/**
 * Run `factory answer <batch> [<answer>…]` in the checkout at `cwd`: resume a batch blocked on a question in a fresh
 * container, from its code as it was left, its journal, and the answer. Resolves to 0 when the batch is done, else 1.
 * `io` as for `run`.
 */
export async function answer(args, given) {
  const io = withDefaults(given);
  const { git, out, err, ask, now } = io;
  const [which, ...words] = args;
  if (!which || which.startsWith('-')) return fail(err, ANSWER_USAGE, 2);

  const top = git(['rev-parse', '--show-toplevel']).trim();
  const runs = runsIn(top);
  const [name, place] = which.includes('/') ? which.split('/') : [latestRun(runs), which];
  const dir = name && join(runs, name, place);
  if (!dir || !existsSync(join(dir, 'state.json'))) return fail(err, `no batch ${which}: name it as <run>/<place>, as factory run reported it, from the runs in ${runs}`);
  const batch = queue(dir, { now });
  const { question, stage } = batch.get();
  if (!question) return fail(err, `batch ${which} has no question waiting; it's ${stage}`);

  const reply = words.length ? words.join(' ') : (await ask(`batch ${which} asks: ${question}\nyour answer: `)).trim();
  if (!reply) return fail(err, 'no answer given; the batch stays blocked');

  const box = prepare(io, { top, run: name });
  if (box.error) return fail(err, `factory answer can't resume the batch${box.error}`);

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
  await watch(box, [batch], { ...io, parallel: 1 });
  return endRun(join(runs, name), io, finish(box, [batch], out));
}

/** When a run ends, pauses, or a resumed or answered batch ends: its digest, from the transcripts alone, with no agent. */
function endRun(runDir, { cwd, release }, code) {
  writeDigest(runDir, { roles: packRoles(cwd, release) });
  return code;
}

/**
 * Ask the next-batch role, each time in a fresh container, for the batch after `batches`, planned so far, until it
 * proposes none. Resolves to `{ batches, reason }`, or `{ error }` when a session fails or proposes nothing readable.
 * At the usage limit it stops with the batches planned so far, and the box paused.
 */
async function plan(box, { spec, dir, out, batches: before }) {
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
        stop(box, container);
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
 * How a batch's next build session starts: its transcript's name, what the run says of it, its prompt, and the
 * change to its state. Answered (`name` and `prompt` given), resumed after a pause, or built from the start.
 */
function startOf(batch, { name, prompt }) {
  const state = batch.get();
  if (name) return { name, says: `going on with the answer in ${state.stage},`, prompt };
  if (state.stage === 'paused') {
    const resumes = (state.resumes ?? 0) + 1;
    return {
      name: `resume-${resumes}`,
      says: `resuming in ${state.pausedIn},`,
      prompt: resumePrompt(state, finishedStages(batch.dir)),
      change: ['resumed', { stage: state.pausedIn, resumes }],
    };
  }
  return { name: 'build', says: 'building', prompt: buildPrompt(state), change: ['started', { stage: 'building' }] };
}

/**
 * Build one batch: `build` headless in its own container, or, for a paused batch, a fresh session going on from its
 * journal. Its stage follows the skills the session invokes, and its cycle the before-PR results it records; after
 * `CYCLES` unclean cycles its container is stopped and it's blocked. At the agent's usage limit its container is
 * stopped and it's paused, which isn't a cycle, and no batch starts after it. A batch whose babysit pass paused goes
 * back to being watched.
 */
async function buildBatch(box, batch, { out, err, name: answered, prompt: given }) {
  if (box.paused) return;
  if (batch.get().stage === 'paused' && batch.get().pausedIn === 'babysit') {
    // Its PR was open when the limit hit: watching it again finds the events its pass didn't settle.
    return void batch.update('resumed', { stage: 'done', question: undefined });
  }
  const { place } = batch.get();
  const container = `factory-${box.run}-${place}`.toLowerCase();
  const { name, says, prompt, change } = startOf(batch, { name: answered, prompt: given });
  const transcript = join(batch.dir, `${name}.jsonl`);
  if (change) batch.update(...change);
  out(`batch ${place}: ${says} in ${box.runtime}; its transcript: ${transcript}\n`);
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
        stop(box, container);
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
