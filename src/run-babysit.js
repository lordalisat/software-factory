// A run's PRs, babysat in short passes (spec decision 27): the run polls each PR its batches opened, and starts one
// `babysit` pass, in a fresh container, for each new event on it, until it's merged, closed or idle.

import { join } from 'node:path';
import { ghWith } from './gh.js';
import { done } from './run-state.js';
import { babysitPrompt } from './run-prompts.js';
import { pause, pool, session, usageLimit } from './run-session.js';

/** How long the run waits between polls of its PRs, and how long a quiet PR takes to go idle (decision 27). */
const POLL = 5 * 60_000;
const IDLE = 60 * 60_000;

/** The most babysit passes one PR gets before it's blocked: a guard against events no pass can settle. */
const PASSES = 10;

/** The check results that fail, as `gh pr view`'s status check rollup names them. */
const FAILED = new Set(['FAILURE', 'ERROR', 'TIMED_OUT', 'CANCELLED', 'ACTION_REQUIRED', 'STARTUP_FAILURE']);

/**
 * Watch the PRs of `batches` that are done and still open: poll each, every few minutes, and start one babysit pass for
 * each PR with an event no pass has seen yet, `parallel` at once. A PR stops being watched when it's merged, closed or
 * idle, when its pass blocks on a question, or when it can't be polled. No container runs between events. After a
 * usage limit, the run starts no pass and stops polling: `factory run --resume` watches the PRs again.
 */
export async function watch(box, batches, { out, err, parallel, wait, now }) {
  const open = () => batches.filter((b) => done(b) && b.get().pr && !b.get().ended);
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
  const gh = ghWith(exec, { env: { ...env, GH_TOKEN: secrets.GH_TOKEN } });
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

/**
 * One `babysit` pass over a batch's PR in a fresh container on its clone, for `events`, or from an answer's `prompt`.
 * Once the pass ends, its events are seen. A pass whose report asks the person something blocks the batch with the
 * question; so does a PR that took its last allowed pass. At the usage limit the batch pauses, its events unseen.
 * Resolves to whether the pass settled the PR's events.
 */
export async function babysitPass(box, batch, { out, err, events = [], name: given, prompt: answered }) {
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
