// A run's state, the factory's own (spec decision 25): the run folders under `.factory/runs/`, and per batch its
// `state.json`, with every change appended to its `journal.jsonl`. The agent never writes it.

import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** The folder holding the runs of the checkout at `top`, each named for when it started. */
export const runsIn = (top) => join(top, '.factory', 'runs');

/** The runs under `runs`, oldest first. */
export const runNames = (runs) => (existsSync(runs) ? readdirSync(runs).sort() : []);

/** The latest run under `runs`, or undefined when there's none. */
export const latestRun = (runs) => runNames(runs).at(-1);

/** A run folder's name for a run started at `date`. */
export const runName = (date) => date.toISOString().slice(0, 19).replaceAll(':', '-');

/** Whether a batch hasn't run to an end: a usage limit paused it, or kept it from starting. */
export const waiting = (batch) => ['paused', 'queued'].includes(batch.get().stage);

/** Whether a batch is done: built to its PR, or to the end of its babysitting. */
export const done = (batch) => batch.get().stage === 'done';

/**
 * A batch's state, kept in `<dir>/state.json`, with every change appended to `<dir>/journal.jsonl` at `now()`: a new
 * one queued from `batch`, or, without it, the one already there.
 */
export function queue(dir, { batch, now = () => new Date() } = {}) {
  mkdirSync(dir, { recursive: true });
  const state = batch ? { ...batch, stage: 'queued', cycle: 0, findings: {} } : JSON.parse(readFileSync(join(dir, 'state.json'), 'utf8'));
  const save = () => writeFileSync(join(dir, 'state.json'), `${JSON.stringify(state, null, 2)}\n`);
  const journal = (event, fields = {}) => appendFileSync(join(dir, 'journal.jsonl'), `${JSON.stringify({ at: now().toISOString(), event, ...fields })}\n`);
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

/** The batches of the run in `dir`, in their places. */
export const batchesOf = (dir, { now } = {}) =>
  readdirSync(dir)
    .filter((d) => /^\d+$/.test(d) && existsSync(join(dir, d, 'state.json')))
    .sort((a, b) => a - b)
    .map((place) => queue(join(dir, place), { now }));

/**
 * The run under `runs` (`name`, or the latest) that a usage limit paused: `{ dir, batches }`, all its batches, when
 * one of them is paused, or `{ dir, planning }`, the plan so far, when it paused while planning.
 */
export function pausedRun(runs, name, { now } = {}) {
  for (const run of name ? [name] : runNames(runs).reverse()) {
    const dir = join(runs, run);
    if (!existsSync(join(dir, 'plan.json'))) {
      if (existsSync(join(dir, 'planning.json'))) return { dir, planning: JSON.parse(readFileSync(join(dir, 'planning.json'), 'utf8')) };
      continue;
    }
    const batches = batchesOf(dir, { now });
    if (batches.some((s) => s.get().stage === 'paused')) return { dir, batches };
  }
  return undefined;
}

/** The stages a batch's journal shows it went through and left, in order: each skill but the one it was last in. */
export function finishedStages(dir) {
  const stages = readFileSync(join(dir, 'journal.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
    .filter((e) => e.event === 'stage')
    .map((e) => e.stage);
  return [...new Set(stages.slice(0, -1))];
}
