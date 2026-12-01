#!/usr/bin/env node
// babysit's view of one PR, and its replies (spec decisions 10, 27, 30). Reads and writes through gh only.
//   pr.js status <PR> [--idle <minutes>]
//   pr.js reply <PR> --body <file> <ref>...
// status prints what a pass must handle: the PR's state, how far it's behind its base branch, its failing
// and running checks (CI and external tools alike), and every comment or review nobody has handled yet
// (people and review tools alike), then `next: act | wait | stop` and why.
// reply posts a reply that marks each ref (comment/<id>, review-comment/<id> or review/<id>) handled.
// A reply to one review comment goes into its thread; any other reply is a comment on the PR.
// It never merges, resolves a thread or dismisses a review: it has no command that could.
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { parseArgs } from 'node:util';

const USAGE = `usage: pr.js status <PR> [--idle <minutes>]
       pr.js reply <PR> --body <file> <ref>...   (ref: comment/<id>, review-comment/<id> or review/<id>)`;
const IDLE = 60;
const MARK = /<!-- babysit handled: ([^>]*?) -->/g;
const REF = /^(comment|review-comment|review)\/\d+$/;
const FAILED = new Set(['FAILURE', 'ERROR', 'TIMED_OUT', 'CANCELLED', 'ACTION_REQUIRED', 'STARTUP_FAILURE']);

const fail = (message, code = 1) => {
  console.error(message);
  process.exit(code);
};

function gh(args, input) {
  const run = spawnSync('gh', args, { input, encoding: 'utf8' });
  if (run.status !== 0) fail(`gh ${args.slice(0, 2).join(' ')} failed: ${run.error ? 'gh is not available' : run.stderr.trim() || `exit ${run.status}`}`);
  return run.stdout;
}
/** Every item of a paginated REST list, one per line from `--jq '.[]'`. */
const list = (path) => gh(['api', '--paginate', path, '--jq', '.[]']).split('\n').filter(Boolean).map((line) => JSON.parse(line));

let parsed;
try {
  parsed = parseArgs({ allowPositionals: true, options: { idle: { type: 'string' }, body: { type: 'string' } } });
} catch (error) {
  fail(`${error.message}\n${USAGE}`, 2);
}
const { positionals: [command, pr, ...refs], values } = parsed;
if (!/^\d+$/.test(pr ?? '')) fail(USAGE, 2);

if (command === 'reply') {
  if (!values.body || !refs.length || !refs.every((ref) => REF.test(ref))) fail(USAGE, 2);
  const body = `${readFileSync(values.body, 'utf8').trim()}\n\n<!-- babysit handled: ${refs.join(' ')} -->\n`;
  const [kind, id] = refs[0].split('/');
  if (refs.length === 1 && kind === 'review-comment') {
    // GitHub takes replies on a thread's first comment only.
    const root = gh(['api', `repos/{owner}/{repo}/pulls/comments/${id}`, '--jq', '.in_reply_to_id // .id']).trim();
    gh(['api', '--method', 'POST', `repos/{owner}/{repo}/pulls/${pr}/comments/${root}/replies`, '-F', 'body=@-'], body);
  } else {
    gh(['pr', 'comment', pr, '--body-file', '-'], body);
  }
  console.log(`replied on PR ${pr}, handling ${refs.join(' ')}`);
  process.exit(0);
}

if (command !== 'status' || refs.length || (values.idle && !/^\d+$/.test(values.idle))) fail(USAGE, 2);
const idle = Number(values.idle ?? IDLE);

const view = JSON.parse(gh(['pr', 'view', pr, '--json', 'number,state,headRefName,headRefOid,baseRefName,updatedAt,statusCheckRollup']));
const out = [`pr: #${view.number} ${view.state.toLowerCase()}, head ${view.headRefName} at ${view.headRefOid}, base ${view.baseRefName}`];
const done = (next, why) => {
  console.log([...out, `next: ${next}`, `why: ${why}`].join('\n'));
  process.exit(0);
};
if (view.state !== 'OPEN') done('stop', `the PR is ${view.state.toLowerCase()}`);

// Checks: GitHub Actions and external tools (SonarQube, Codecov, ...) both reach the PR as check runs or statuses.
const checks = (view.statusCheckRollup ?? []).map((c) =>
  c.__typename === 'StatusContext'
    ? { name: c.context, result: c.state, running: ['PENDING', 'EXPECTED'].includes(c.state), url: c.targetUrl }
    : { name: [c.workflowName, c.name].filter(Boolean).join(' / '), result: c.conclusion, running: c.status !== 'COMPLETED', url: c.detailsUrl },
);
const failing = checks.filter((c) => !c.running && FAILED.has(c.result));
const running = checks.filter((c) => c.running);

const behind = Number(gh(['api', `repos/{owner}/{repo}/compare/${view.baseRefName}...${view.headRefOid}`, '--jq', '.behind_by']).trim());

// Comments: people's and review tools' (CodeRabbit, ...) alike. babysit's own replies carry a mark naming what they handled.
const all = [
  ...list(`repos/{owner}/{repo}/issues/${pr}/comments`).map((c) => ({ ref: `comment/${c.id}`, by: c.user?.login, body: c.body ?? '' })),
  ...list(`repos/{owner}/{repo}/pulls/${pr}/comments`).map((c) => ({
    ref: `review-comment/${c.id}`,
    by: c.user?.login,
    on: `${c.path}:${c.line ?? c.original_line ?? ''}`.replace(/:$/, ''),
    body: c.body ?? '',
  })),
  ...list(`repos/{owner}/{repo}/pulls/${pr}/reviews`)
    .filter((r) => r.state !== 'DISMISSED' && r.body?.trim())
    .map((r) => ({ ref: `review/${r.id}`, by: r.user?.login, state: r.state.toLowerCase().replace('_', ' '), body: r.body })),
];
const handled = new Set(all.flatMap((c) => [...c.body.matchAll(MARK)].flatMap((m) => m[1].split(/\s+/))));
const comments = all.filter((c) => !c.body.match(MARK) && !handled.has(c.ref));

if (behind > 0) out.push(`behind: ${behind} commit(s) behind ${view.baseRefName}`);
const lines = (title, items, line) => {
  if (items.length) out.push(`${title}:`, ...items.map(line));
};
lines('failing', failing, (c) => `- ${c.name}: ${c.result.toLowerCase()}${c.url ? ` ${c.url}` : ''}`);
lines('running', running, (c) => `- ${c.name}`);
lines('comments', comments, (c) =>
  [`- ${c.ref} by ${c.by}${c.on ? ` on ${c.on}` : ''}${c.state ? ` (${c.state})` : ''}:`, ...c.body.trim().split('\n').map((l) => `  > ${l}`)].join('\n'),
);

if (behind > 0 || failing.length || comments.length) {
  done('act', [behind > 0 && 'behind its base', failing.length && 'failing checks', comments.length && 'comments to handle'].filter(Boolean).join(', '));
}
if (running.length) done('wait', `${running.length} check(s) running`);
const quiet = Math.floor((Date.now() - Date.parse(view.updatedAt)) / 60000);
if (quiet >= idle) done('stop', `idle: nothing has happened on the PR for ${quiet} minutes`);
done('wait', `nothing to handle; idle after ${idle} quiet minutes, now ${quiet}`);
