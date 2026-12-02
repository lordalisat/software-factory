import { test } from 'node:test';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { shownResults } from './fixtures.js';

// babysit (spec decisions 10, 27, 30): watches one PR. Every test stubs gh and git on PATH: none touches a real PR.
const SKILL = new URL('../skills/babysit/', import.meta.url).pathname;
const OPEN = new URL('../skills/open-pr/open.js', import.meta.url).pathname;
const text = () => readFileSync(join(SKILL, 'SKILL.md'), 'utf8');
const front = () => text().match(/^---\n([\s\S]*?)\n---\n/)?.[1] ?? '';
const commands = () => [...text().matchAll(/`([^`\n]+)`|```sh\n([\s\S]*?)```/g)].map((m) => m[1] ?? m[2]);

test('the factory owns babysit, model-invoked by its name', () => {
  assert.match(front(), /^name: babysit$/m);
  assert.match(front(), /^description: .*PR/m);
  assert.doesNotMatch(front(), /disable-model-invocation/);
});

test('it never merges, force-pushes, rebases, resolves a thread or dismisses a review', () => {
  for (const command of commands()) {
    assert.doesNotMatch(command, /gh pr (merge|review)|--force|push -f|\brebase\b|resolveReviewThread|dismiss|--admin/, command);
  }
  assert.match(text(), /never\*\* merge, force-push, rebase, resolve someone else's review thread, or dismiss a review/i);
});

test('a branch behind its base gets the base merged in, never rebased', () => {
  const body = text();
  assert.ok(commands().includes('git merge origin/<base branch>'));
  assert.match(body, /Resolve each conflict/);
  assert.match(body, /Never rebase/);
});

test('each fix goes through implement-and-review, then the push updates the evidence through open-pr', () => {
  const body = text();
  assert.match(body, /Run the `implement-and-review` skill with the spec's path and the list of fixes/);
  assert.doesNotMatch(body, /step 5 of the `build` skill/);
  assert.match(body, /`factory before-pr show`/);
  assert.ok(commands().some((c) => c.includes('open.js --edit <PR> --results')));
  assert.ok(body.indexOf('implement-and-review` skill with') < body.indexOf('git push origin HEAD'));
  assert.ok(body.indexOf('git push origin HEAD') < body.indexOf('open.js --edit'));
});

test('design, spec, scope and disagreement go to the person; concrete changes are made and replied to', () => {
  const body = text();
  assert.match(body, /questions the design or the spec, you disagree with it, or doing it would widen the PR's scope/);
  assert.match(body, /Don't act on it/);
  assert.match(body, /`asks:`/);
  assert.match(body, /Say what changed and in which commit/);
});

test('external tools are handled like CI and a person (decision 30)', () => {
  assert.match(text(), /SonarQube[\s\S]*failing check like CI's/);
  assert.match(text(), /CodeRabbit[\s\S]*comment like a person's/);
});

test('one PR and no loop makes one pass and exits; it stops on merge, close or idle', () => {
  const body = text();
  assert.match(body, /\*\*One pass\*\*: when you're told to make one pass, when you run headless/);
  assert.match(body, /Make one pass, report, and exit/);
  assert.match(body, /`factory run`/);
  assert.match(body, /merged, closed or idle/);
  assert.match(body, /babysit: #<PR> <open \| merged \| closed \| idle>/);
});

test('when its PR is merged, it runs the after-merge sweep before it reports', () => {
  assert.match(text(), /merged[^\n]*run `factory clean-up`/);
});

test("code changes go through implement-and-review, which runs the pack's implement role, as build's do", () => {
  const body = text();
  assert.match(body, /Fix the cause, not the check/);
  assert.doesNotMatch(body, /\*\*Concrete changes\*\*: make each one/);
  assert.doesNotMatch(body, /Run the implement role/);
});

test('it refuses while a skill it uses is shadowed (A4)', () => {
  const line = text().split('\n').find((l) => l.includes('`factory find-shadowed'));
  for (const skill of ['babysit', 'implement-and-review', 'open-pr']) assert.ok(line.includes(skill), skill);
});

// pr.js and open.js --edit, against a stubbed gh.

const HEAD = 'c'.repeat(40);
const minutesAgo = (n) => new Date(Date.now() - n * 60000).toISOString();
const check = (name, conclusion, status = 'COMPLETED') => ({ __typename: 'CheckRun', workflowName: 'factory', name, status, conclusion, detailsUrl: `https://ci.test/${name}` });

function github(state = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'babysit-'));
  const calls = join(dir, 'calls');
  const pr = {
    view: { number: 7, state: 'OPEN', headRefName: 'search', headRefOid: HEAD, baseRefName: 'main', updatedAt: minutesAgo(5), statusCheckRollup: [check('check', 'SUCCESS')] },
    body: '## Summary\n\nSearch.\n\n## Evidence\n\nold evidence\n\n## Batch\n\nSpec: docs/specs/search.md\n',
    behind: 0,
    issueComments: [],
    reviewComments: [],
    reviews: [],
    ...state,
  };
  writeFileSync(join(dir, 'pr.json'), JSON.stringify(pr));
  writeFileSync(
    join(dir, 'gh'),
    `#!${process.execPath}
const { appendFileSync, readFileSync } = process.getBuiltinModule('node:fs');
const args = process.argv.slice(2);
const stdin = args.includes('-') || args.includes('body=@-') ? readFileSync(0, 'utf8') : '';
appendFileSync(${JSON.stringify(calls)}, JSON.stringify({ args, stdin }) + '\\n');
const pr = JSON.parse(readFileSync(${JSON.stringify(join(dir, 'pr.json'))}, 'utf8'));
const path = args.find((a) => a.startsWith('repos/')) ?? '';
const each = (items) => items.map((i) => JSON.stringify(i) + '\\n').join('');
const say = (text) => process.stdout.write(text);
if (args[0] === 'pr' && args[1] === 'view') say(JSON.stringify(args.includes('body,headRefOid') ? { body: pr.body, headRefOid: pr.view.headRefOid } : pr.view));
else if (args[0] === 'pr' && ['edit', 'comment'].includes(args[1])) say('');
else if (path.includes('/compare/')) say(pr.behind + '\\n');
else if (path.endsWith('/issues/7/comments')) say(each(pr.issueComments));
else if (path.endsWith('/pulls/7/comments')) say(each(pr.reviewComments));
else if (path.endsWith('/pulls/7/reviews')) say(each(pr.reviews));
else if (/pulls\\/comments\\/\\d+$/.test(path)) { const c = pr.reviewComments.find((c) => path.endsWith('/' + c.id)); say(String(c.in_reply_to_id ?? c.id) + '\\n'); }
else if (path.endsWith('/replies')) say('{}');
else { process.stderr.write('unexpected gh ' + args.join(' ')); process.exit(9); }
`,
    { mode: 0o755 },
  );
  // git is stubbed too, and fails on any call: pr.js and open.js --edit read only through gh.
  writeFileSync(join(dir, 'git'), `#!${process.execPath}\nprocess.exit(1);\n`, { mode: 0o755 });
  const run = (script, args) =>
    spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', env: { ...process.env, PATH: `${dir}:/usr/bin:/bin` } });
  return {
    dir,
    pr: (...args) => run(join(SKILL, 'pr.js'), args),
    open: (...args) => run(OPEN, args),
    calls: () => (existsSync(calls) ? readFileSync(calls, 'utf8').trim().split('\n').map(JSON.parse) : []),
    file: (name, content) => (writeFileSync(join(dir, name), content), join(dir, name)),
  };
}

const next = (stdout) => stdout.match(/^next: (\w+)$/m)?.[1];

test('a failing CI run and a failing external check both make the pass act (A16, decision 30)', () => {
  const gh = github({
    view: {
      ...baseView(),
      statusCheckRollup: [
        check('check', 'FAILURE'),
        { __typename: 'StatusContext', context: 'SonarCloud Code Analysis', state: 'FAILURE', targetUrl: 'https://sonar.test/7' },
        check('review', 'SUCCESS'),
      ],
    },
  });
  const { status, stdout, stderr } = gh.pr('status', '7');

  assert.equal(status, 0, stderr);
  assert.equal(next(stdout), 'act');
  assert.match(stdout, /failing:\n- factory \/ check: failure https:\/\/ci\.test\/check\n- SonarCloud Code Analysis: failure https:\/\/sonar\.test\/7/);
  assert.doesNotMatch(stdout, /review: success/);
});

test("people's and review tools' comments and reviews are listed with their refs; handled ones aren't", () => {
  const gh = github({
    issueComments: [
      { id: 11, user: { login: 'alice' }, body: 'Please rename `q` to `query`.' },
      { id: 12, user: { login: 'coderabbitai[bot]' }, body: 'Consider guarding against an empty page.' },
      { id: 13, user: { login: 'bram' }, body: 'Renamed in abc123.\n\n<!-- babysit handled: comment/10 review/30 -->' },
      { id: 10, user: { login: 'bob' }, body: 'Old ask.' },
    ],
    reviewComments: [
      { id: 21, user: { login: 'alice' }, path: 'src/search.js', line: 4, body: 'Why a cache here at all?' },
      { id: 22, in_reply_to_id: 21, user: { login: 'bram' }, path: 'src/search.js', line: 4, body: 'Asked.\n<!-- babysit handled: review-comment/99 -->' },
    ],
    reviews: [
      { id: 30, user: { login: 'carol' }, state: 'CHANGES_REQUESTED', body: 'See inline.' },
      { id: 31, user: { login: 'carol' }, state: 'COMMENTED', body: '' },
      { id: 32, user: { login: 'dave' }, state: 'CHANGES_REQUESTED', body: 'Split the migration out.' },
    ],
  });
  const { stdout } = gh.pr('status', '7');

  assert.equal(next(stdout), 'act');
  const refs = [...stdout.matchAll(/^- ((?:comment|review-comment|review)\/\d+)/gm)].map((m) => m[1]);
  assert.deepEqual(refs, ['comment/11', 'comment/12', 'review-comment/21', 'review/32']);
  assert.match(stdout, /- comment\/12 by coderabbitai\[bot\]:\n  > Consider guarding/);
  assert.match(stdout, /- review-comment\/21 by alice on src\/search\.js:4:\n  > Why a cache/);
  assert.match(stdout, /- review\/32 by dave \(changes requested\):/);
});

test('a branch behind its base makes the pass act, naming the base', () => {
  const { stdout } = github({ behind: 3 }).pr('status', '7');
  assert.equal(next(stdout), 'act');
  assert.match(stdout, /behind: 3 commit\(s\) behind main/);
});

test('it stops on merge and on close, reading nothing else', () => {
  for (const state of ['MERGED', 'CLOSED']) {
    const gh = github({ view: { ...baseView(), state } });
    const { stdout } = gh.pr('status', '7');
    assert.equal(next(stdout), 'stop', state);
    assert.match(stdout, new RegExp(`the PR is ${state.toLowerCase()}`));
    assert.equal(gh.calls().length, 1);
  }
});

test('with nothing to handle it waits, then stops once idle for the set time', () => {
  const quiet = (minutes, ...args) => github({ view: { ...baseView(), updatedAt: minutesAgo(minutes) } }).pr('status', '7', ...args).stdout;
  assert.equal(next(quiet(5)), 'wait');
  assert.equal(next(quiet(61)), 'stop');
  assert.match(quiet(61), /idle/);
  assert.equal(next(quiet(20, '--idle', '15')), 'stop');
});

test('running checks make it wait, not stop, even when idle', () => {
  const { stdout } = github({ view: { ...baseView(), updatedAt: minutesAgo(500), statusCheckRollup: [check('check', null, 'IN_PROGRESS')] } }).pr('status', '7');
  assert.equal(next(stdout), 'wait');
  assert.match(stdout, /running:\n- factory \/ check/);
});

function baseView() {
  return { number: 7, state: 'OPEN', headRefName: 'search', headRefOid: HEAD, baseRefName: 'main', updatedAt: minutesAgo(5), statusCheckRollup: [check('check', 'SUCCESS')] };
}

test('a reply to one review comment goes into its thread and marks it handled', () => {
  const gh = github({ reviewComments: [{ id: 21, user: { login: 'alice' }, body: 'x' }, { id: 23, in_reply_to_id: 21, user: { login: 'alice' }, body: 'Also rename it.' }] });
  const { status, stderr } = gh.pr('reply', '7', '--body', gh.file('reply.md', 'Renamed `q` to `query` in abc123.\n'), 'review-comment/23');

  assert.equal(status, 0, stderr);
  const post = gh.calls().find((c) => c.args.includes('POST'));
  assert.deepEqual(post.args, ['api', '--method', 'POST', 'repos/{owner}/{repo}/pulls/7/comments/21/replies', '-F', 'body=@-']);
  assert.equal(post.stdin, 'Renamed `q` to `query` in abc123.\n\n<!-- babysit handled: review-comment/23 -->\n');
});

test('a reply handling comments and reviews is one comment on the PR, and a later status skips them', () => {
  const gh = github({ issueComments: [{ id: 11, user: { login: 'alice' }, body: 'Rename it.' }], reviews: [{ id: 32, user: { login: 'dave' }, state: 'CHANGES_REQUESTED', body: 'Split it.' }] });
  gh.pr('reply', '7', '--body', gh.file('reply.md', 'Done in abc123.'), 'comment/11', 'review/32');

  const comment = gh.calls().find((c) => c.args[1] === 'comment');
  assert.deepEqual(comment.args, ['pr', 'comment', '7', '--body-file', '-']);
  assert.match(comment.stdin, /<!-- babysit handled: comment\/11 review\/32 -->/);

  const after = github({
    issueComments: [{ id: 11, user: { login: 'alice' }, body: 'Rename it.' }, { id: 14, user: { login: 'bram' }, body: comment.stdin }],
    reviews: [{ id: 32, user: { login: 'dave' }, state: 'CHANGES_REQUESTED', body: 'Split it.' }],
  });
  assert.equal(next(after.pr('status', '7').stdout), 'wait');
});

test('pr.js only reads the PR and posts replies: no merge, resolve, dismiss or edit of anything else', () => {
  const gh = github({ issueComments: [{ id: 11, user: { login: 'alice' }, body: 'x' }], reviewComments: [{ id: 21, user: { login: 'a' }, body: 'y' }] });
  gh.pr('status', '7');
  gh.pr('reply', '7', '--body', gh.file('r.md', 'ok'), 'review-comment/21');
  gh.pr('reply', '7', '--body', gh.file('r.md', 'ok'), 'comment/11');

  for (const { args } of gh.calls()) {
    const allowed =
      (args[0] === 'pr' && ['view', 'comment'].includes(args[1])) ||
      (args[0] === 'api' && (!args.includes('--method') || args.at(-3).endsWith('/replies')));
    assert.ok(allowed, args.join(' '));
    assert.doesNotMatch(args.join(' '), /merge|graphql|resolve|dismiss|PUT|PATCH|DELETE/);
  }
});

test('bad arguments get the usage', () => {
  const gh = github();
  for (const args of [[], ['status'], ['status', 'x'], ['reply', '7', 'comment/1'], ['reply', '7', '--body', 'f', 'thread/1'], ['status', '7', '--idle', 'soon']]) {
    assert.equal(gh.pr(...args).status, 2, args.join(' '));
  }
});

const RESULTS = shownResults({ head: HEAD });

test("open.js --edit replaces only the PR's evidence, with passing results for its head commit (A16)", () => {
  const gh = github();
  const { status, stdout, stderr } = gh.open('--edit', '7', '--results', gh.file('results.md', RESULTS));

  assert.equal(status, 0, stderr);
  assert.match(stdout, new RegExp(`evidence is now the before-PR results for ${HEAD}`));
  const edit = gh.calls().find((c) => c.args[1] === 'edit');
  assert.deepEqual(edit.args, ['pr', 'edit', '7', '--body-file', '-']);
  assert.match(edit.stdin, /^## Summary\n\nSearch\.\n\n## Evidence\n\nbefore-pr: pass\ncommit: c{40}\n/);
  assert.match(edit.stdin, /### Security\nsecurity: pass\n\n### Impact\n\nimpact: low\n[\s\S]*\n\n## Batch\n\nSpec: docs\/specs\/search\.md\n$/);
  assert.doesNotMatch(edit.stdin, /old evidence/);
});

test("open.js --edit refuses results not for the PR's head, or failed ones, and edits nothing", () => {
  for (const results of [shownResults({ head: 'd'.repeat(40) }), shownResults({ head: HEAD, verdict: 'fail' })]) {
    const gh = github();
    const { status, stderr } = gh.open('--edit', '7', '--results', gh.file('results.md', results));
    assert.equal(status, 1);
    assert.match(stderr, /push HEAD|failed/);
    assert.equal(gh.calls().some((c) => c.args[1] === 'edit'), false);
  }
});

test('open.js --edit takes no title, draft or closing lines', () => {
  const gh = github();
  assert.equal(gh.open('--edit', '7', '--results', gh.file('r.md', RESULTS), '--title', 'x').status, 2);
});
