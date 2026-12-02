import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn as realSpawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { answer as factoryAnswer, run } from '../src/run.js';

// `factory run` with one batch. No test starts a container or an agent: git, the container runtime and the
// devcontainer CLI are recorded fakes, and the batch's container is a node process printing a canned event stream.

const GITHUB_TOKEN = 'github_pat_SECRET1';
const AGENT_TOKEN = 'sk-ant-oat01-SECRET2';
const CREDENTIALS = { FACTORY_GITHUB_TOKEN: GITHUB_TOKEN, CLAUDE_CODE_OAUTH_TOKEN: AGENT_TOKEN };

/** A checkout: a folder with a devcontainer and a manifest listing claude-code. */
function checkout({ devcontainer = '{\n  // a comment\n  "image": "node:24",\n  "remoteUser": "node",\n  "postCreateCommand": "npx skills install",\n}\n', agents = '[claude-code]' } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'factory-checkout-'));
  writeFileSync(join(dir, 'factory.yaml'), `agents: ${agents}\n`);
  if (devcontainer !== null) {
    mkdirSync(join(dir, '.devcontainer'));
    writeFileSync(join(dir, '.devcontainer', 'devcontainer.json'), devcontainer);
  }
  return dir;
}

/** A fake git for the checkout at `top`: it answers what `factory run` asks, and records every call. */
function fakeGit(top, { origin = 'git@github.com:acme/shop.git' } = {}) {
  const calls = [];
  const git = (args) => {
    calls.push(args);
    const key = args.join(' ');
    if (key === 'rev-parse --show-toplevel') return `${top}\n`;
    if (key === 'rev-parse --path-format=absolute --git-common-dir') return `${top}/.git\n`;
    if (key === 'remote get-url origin') return `${origin}\n`;
    if (key.startsWith('config --get user.')) return args[2] === 'user.name' ? 'Pat\n' : 'pat@example.com\n';
    if (args[0] === 'clone') mkdirSync(args.at(-1), { recursive: true });
    return '';
  };
  return { git, calls };
}

/**
 * A fake spawnSync for the runtime and the devcontainer CLI: `missing` programs aren't installed,
 * and a call whose joined args match `failing` exits 1 with that stderr.
 */
function fakeExec({ missing = [], failing, gh = github([{ state: 'MERGED' }]) } = {}) {
  const calls = [];
  const exec = (program, args, options) => {
    calls.push({ program, args, options });
    if (program === 'gh' && !missing.includes('gh')) return { status: 0, stdout: gh(args), stderr: '' };
    if (missing.includes(program) || (program === 'npx' && missing.includes('npx'))) return { error: { code: 'ENOENT' }, status: null };
    if (failing && `${program} ${args.join(' ')}`.includes(failing)) return { status: 1, stdout: '', stderr: 'the build broke\n' };
    return { status: 0, stdout: '', stderr: '' };
  };
  return { exec, calls };
}

/**
 * A fake GitHub, through `gh`: each poll of a PR (its `gh pr view`) sees the next of `snapshots`, the last one again
 * once they run out. A snapshot is `{ state, head, updatedAt, checks, behind, comments }`; `comments` are the refs of
 * those not yet marked handled, such as `['comment/5']`.
 */
function github(snapshots) {
  let polls = 0;
  let now;
  const gh = (args) => {
    if (args[0] === 'pr' && args[1] === 'view') now = snapshots[Math.min(polls++, snapshots.length - 1)];
    const { state = 'OPEN', head = 'aaa111', updatedAt = '2026-12-01T09:29:00Z', checks = [], behind = 0, comments = [] } = now ?? {};
    if (args[0] === 'pr') return JSON.stringify({ state, headRefOid: head, baseRefName: 'main', updatedAt, statusCheckRollup: checks });
    const path = args.find((a) => a.startsWith('repos/'));
    if (path.includes('/compare/')) return `${behind}\n`;
    const kind = { issues: 'comment', comments: 'review-comment', reviews: 'review' }[path.includes('/issues/') ? 'issues' : path.split('/').at(-1)];
    return comments
      .filter((ref) => ref.startsWith(`${kind}/`))
      .map((ref) => `${ref.split('/')[1]}\n`)
      .join('');
  };
  gh.polls = () => polls;
  return gh;
}

/**
 * A fake spawn for the containers: records each call's args and env, and runs a node process printing the lines
 * `respond(prompt, args)` returns (`{ lines, status, delay }`), `delay` ms after it starts.
 */
function fakeSpawn(respond = () => ({})) {
  const calls = [];
  let running = 0;
  const spawn = (program, args, options) => {
    const prompt = args.find((a) => a.startsWith('FACTORY_PROMPT='))?.slice('FACTORY_PROMPT='.length) ?? '';
    calls.push({ program, args, options, prompt });
    const { lines = [], status = 0, delay = 0 } = respond(prompt, args);
    const script = `setTimeout(() => { for (const l of ${JSON.stringify(lines)}) process.stdout.write(l + '\\n'); process.stderr.write('restored ${GITHUB_TOKEN}\\n'); process.exit(${status}); }, ${delay});`;
    const child = realSpawn(process.execPath, ['-e', script], { stdio: ['ignore', 'pipe', 'pipe'] });
    spawn.maxRunning = Math.max(spawn.maxRunning ?? 0, ++running);
    child.on('close', () => running--);
    return child;
  };
  return { spawn, calls, maxRunning: () => spawn.maxRunning ?? 0 };
}

/** The legacy shape: every container prints `lines` and exits `status`. */
const printing = (lines = [], status = 0) => fakeSpawn(() => ({ lines, status }));

const passing = () => [{ rule: 'manifest', status: 'pass', problems: [] }];

function harness({ top = checkout(), cwd = top, env = CREDENTIALS, doctor = passing, gh, exec = fakeExec({ gh }), spawn = printing(), git = fakeGit(top), answer = 'y' } = {}) {
  let out = '';
  let err = '';
  const io = { cwd, env: { PATH: '/usr/bin', HOME: '/home/pat', ...env }, out: (s) => (out += s), err: (s) => (err += s) };
  const asked = [];
  const ask = async (question) => {
    asked.push({ question, out, spawned: spawn.calls.length });
    return answer;
  };
  const waits = [];
  const wait = async (ms) => void waits.push(ms);
  const deps = { doctor, exec: exec.exec, spawn: spawn.spawn, git: git.git, ask, wait, now: () => new Date('2026-12-01T09:30:00Z') };
  return {
    top,
    exec,
    spawn,
    git,
    asked,
    waits,
    go: async (args = ['specs/shop.md', '.scratch/shop/issues/01-cart.md']) => ({ status: await run(args, { ...io, ...deps }), out, err }),
    answer: async (args) => {
      out = '';
      err = '';
      return { status: await factoryAnswer(args, { ...io, ...deps }), out, err };
    },
  };
}

test('a project below the checkout\'s root runs from its own folder in the clone, with the run folder at the root', async () => {
  const top = mkdtempSync(join(tmpdir(), 'factory-repo-'));
  const project = checkout();
  const cwd = join(top, 'example');
  mkdirSync(cwd);
  for (const path of ['factory.yaml', '.devcontainer']) cpSync(join(project, path), join(cwd, path), { recursive: true });
  const h = harness({ top, cwd, git: fakeGit(top) });
  const { status } = await h.go();

  assert.equal(status, 0);
  const { args } = h.spawn.calls[0];
  assert.equal(args[args.indexOf('-w') + 1], join(runDir(top), '1', 'code', 'example'));
  const build = h.exec.calls.find((c) => c.args.includes('build'));
  assert.equal(build.args[build.args.indexOf('--workspace-folder') + 1], cwd);
});

const runDir = (top) => join(top, '.factory', 'runs', '2026-12-01T09-30-00');

test('without the GitHub token or the agent credential it starts nothing, and says how to get each', async () => {
  const h = harness({ env: {} });
  const { status, err } = await h.go();

  assert.equal(status, 1);
  assert.match(err, /FACTORY_GITHUB_TOKEN.*fine-grained GitHub token.*Contents.*Pull requests/s);
  assert.match(err, /CLAUDE_CODE_OAUTH_TOKEN.*claude setup-token/s);
  assert.deepEqual(h.spawn.calls, []);
});

test('a failing doctor stops it before any container, naming the rule and its fix', async () => {
  const doctor = () => [{ rule: 'skills lock', status: 'fail', problems: [{ message: 'tdd is missing', fix: 'run npx skills add' }] }];
  const h = harness({ doctor });
  const { status, err } = await h.go();

  assert.equal(status, 1);
  assert.match(err, /the doctor fails/);
  assert.match(err, /skills lock: tdd is missing\n\s+fix: run npx skills add/);
  assert.deepEqual(h.spawn.calls, []);
});

test("a devcontainer that doesn't build stops it before any container, with the build's output", async () => {
  const h = harness({ exec: fakeExec({ failing: '@devcontainers/cli' }) });
  const { status, err } = await h.go();

  assert.equal(status, 1);
  assert.match(err, /the devcontainer doesn't build/);
  assert.match(err, /the build broke/);
  assert.deepEqual(h.spawn.calls, []);
});

test('without a devcontainer, a container runtime or Claude Code in the manifest, it names each fix', async () => {
  const h = harness({ top: checkout({ devcontainer: null, agents: '[codex]' }), exec: fakeExec({ missing: ['podman', 'docker'] }) });
  const { status, err } = await h.go();

  assert.equal(status, 1);
  assert.match(err, /\.devcontainer\/devcontainer\.json/);
  assert.match(err, /install podman or docker/);
  assert.match(err, /claude-code/);
  assert.deepEqual(h.spawn.calls, []);
});

test('it needs a spec', async () => {
  const h = harness();
  const { status, err } = await h.go([]);

  assert.equal(status, 2);
  assert.match(err, /usage: factory run <spec-path> \[<item>…\]/);
});

// The batch's container

test("the batch's code is a shared clone of the checkout, its remote pointed at GitHub over https", async () => {
  const h = harness();
  await h.go();

  const code = join(runDir(h.top), '1', 'code');
  assert.deepEqual(h.git.calls.find((a) => a[0] === 'clone'), ['clone', '--shared', '--quiet', h.top, code]);
  assert.ok(h.git.calls.some((a) => a.join(' ') === `-C ${code} remote set-url origin https://github.com/acme/shop.git`));
  assert.ok(!h.git.calls.some((a) => a[0] === 'worktree'));
});

test("the container gets only the read-only objects, its batch's folder, the cache volume and the two tokens", async () => {
  const h = harness();
  const { status } = await h.go();

  assert.equal(status, 0);
  const [{ program, args, options }] = h.spawn.calls;
  assert.equal(program, 'podman');
  const flagged = (flag) => args.flatMap((a, i) => (args[i - 1] === flag ? [a] : []));
  assert.deepEqual(flagged('-v'), [
    `${h.top}/.git/objects:${h.top}/.git/objects:ro`,
    `${join(runDir(h.top), '1')}:${join(runDir(h.top), '1')}`,
    'factory-cache:/factory-cache',
  ]);
  const envNames = flagged('-e').map((e) => e.split('=')[0]);
  assert.deepEqual(envNames.sort(), ['CLAUDE_CODE_OAUTH_TOKEN', 'FACTORY_PROMPT', 'GH_TOKEN', 'NUGET_PACKAGES', 'npm_config_cache'].sort());
  // The tokens pass by name, so their values are never on a command line.
  assert.ok(!args.join(' ').includes(GITHUB_TOKEN) && !args.join(' ').includes(AGENT_TOKEN));
  assert.equal(options.env.GH_TOKEN, GITHUB_TOKEN);
  assert.equal(options.env.CLAUDE_CODE_OAUTH_TOKEN, AGENT_TOKEN);
  // No ssh-agent, no container socket, no other host path.
  assert.doesNotMatch(args.join(' '), /SSH_AUTH_SOCK|docker\.sock|podman\.sock|--privileged/);
  assert.ok(args.includes('--user') && args[args.indexOf('--user') + 1] === 'node');
});

test('the container runs the post-create step, then build headless in Claude Code, streaming its events', async () => {
  const h = harness();
  await h.go();

  const { args } = h.spawn.calls[0];
  const script = args.at(-1);
  assert.match(script, /git fetch --quiet origin && git remote set-head origin --auto/);
  assert.match(script, /npx skills install/);
  assert.match(script, /claude -p "\$FACTORY_PROMPT" --output-format stream-json --verbose --dangerously-skip-permissions/);
  const prompt = args.find((a) => a.startsWith('FACTORY_PROMPT=')).slice('FACTORY_PROMPT='.length);
  assert.match(prompt, /build/);
  assert.match(prompt, /specs\/shop\.md/);
  assert.match(prompt, /01-cart\.md/);
  assert.match(prompt, /open-pr/);
});

test("the session's transcript lands in the run folder with both tokens redacted", async () => {
  const lines = [
    JSON.stringify({ type: 'system', subtype: 'init' }),
    JSON.stringify({ type: 'assistant', text: `export GH_TOKEN=${GITHUB_TOKEN} and ${AGENT_TOKEN}` }),
    JSON.stringify({ type: 'result', result: 'opened https://github.com/acme/shop/pull/7' }),
  ];
  const h = harness({ spawn: printing(lines) });
  const { status, out } = await h.go();

  assert.equal(status, 0);
  const transcript = join(runDir(h.top), '1', 'build.jsonl');
  const text = readFileSync(transcript, 'utf8');
  assert.equal(text.trim().split('\n').length, 3);
  assert.ok(!text.includes(GITHUB_TOKEN) && !text.includes(AGENT_TOKEN));
  assert.match(text, /\[redacted\]/);
  const log = readFileSync(join(runDir(h.top), '1', 'build.log'), 'utf8');
  assert.ok(!log.includes(GITHUB_TOKEN));
  assert.match(out, /build\.jsonl/);
});

test('the run folder ignores itself', async () => {
  const h = harness();
  await h.go();

  assert.equal(readFileSync(join(h.top, '.factory', '.gitignore'), 'utf8'), '*\n');
});

test("a batch whose container fails ends failed, naming its status and its transcript", async () => {
  const h = harness({ spawn: printing([], 3) });
  const { status, err } = await h.go();

  assert.equal(status, 1);
  assert.equal(JSON.parse(readFileSync(join(runDir(h.top), '1', 'state.json'), 'utf8')).stage, 'failed');
  assert.match(err, /exited 3.*build\.jsonl/s);
});

test('every batch on the machine shares one package cache volume, readable by the container user', async () => {
  const first = harness();
  await first.go();
  const second = harness();
  await second.go();

  for (const h of [first, second]) {
    const args = h.spawn.calls[0].args;
    assert.ok(args.includes('factory-cache:/factory-cache'));
    assert.ok(args.includes('npm_config_cache=/factory-cache/npm'));
    assert.ok(args.includes('NUGET_PACKAGES=/factory-cache/nuget'));
  }
  const prepare = first.exec.calls.find((c) => c.args.includes('factory-cache:/factory-cache'));
  assert.ok(prepare, 'the cache volume is prepared');
});

test('docker serves when podman is missing', async () => {
  const h = harness({ exec: fakeExec({ missing: ['podman'] }) });
  await h.go();

  assert.equal(h.spawn.calls[0].program, 'docker');
  const build = h.exec.calls.find((c) => c.args.includes('@devcontainers/cli@0.72.0'));
  assert.ok(build.args.includes('--docker-path') && build.args[build.args.indexOf('--docker-path') + 1] === 'docker');
});

test('nothing is written into the checkout but the ignored run folder', async () => {
  const h = harness();
  await h.go();

  assert.ok(existsSync(join(runDir(h.top), '1')));
  assert.ok(!h.git.calls.some((a) => a[0] === 'config' && !a.includes('--get')), 'no git config is written in the checkout');
});

// The run: its plan, the person's approval, and the batches two at a time

const result = (text) => JSON.stringify({ type: 'result', subtype: 'success', result: text });
const proposal = (tickets, description) =>
  result(`Here's the next batch.\n\nspec: specs/shop.md\nbatch:\n${tickets.map((t) => `- ${t}`).join('\n')}\ndescription: ${description}\nwhy one PR: they belong together\nleft out:\n- none`);
const NONE = result('spec: specs/shop.md\nbatch: none\nreason: every open ticket is in the plan');

/** A next-batch role that proposes `batches` in turn, then none; and builds that open a PR each, or as `build` says. */
function planner(batches, build = () => ({ lines: [result('opened https://github.com/acme/shop/pull/7')] })) {
  let asked = 0;
  return fakeSpawn((prompt, args) => {
    if (!prompt.includes('next-batch')) return build(prompt, args);
    const next = batches[asked++];
    return { lines: [JSON.stringify({ type: 'system', subtype: 'init' }), next ? proposal(next.tickets, next.description) : NONE] };
  });
}

const TWO = [
  { tickets: ['.scratch/shop/issues/01-cart.md', '.scratch/shop/issues/02-totals.md'], description: 'a cart with totals' },
  { tickets: ['.scratch/shop/issues/03-checkout.md'], description: 'checkout' },
];

const tool = (name, input, id = 'toolu_1') => JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name, input }] } });
const toolResult = (text, id = 'toolu_1') => JSON.stringify({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content: text }] } });
const recorded = (verdict, commit) => [
  tool('Bash', { command: 'factory before-pr record /tmp/results.md' }),
  toolResult(`before-pr: ${verdict} recorded for ${commit}`),
];

test('given only a spec, it asks the next-batch role until it has the plan, and asks the person once before anything builds', async () => {
  const h = harness({ spawn: planner(TWO) });
  const { status, out } = await h.go(['specs/shop.md']);

  assert.equal(status, 0);
  const plans = h.spawn.calls.filter((c) => c.prompt.includes('next-batch'));
  assert.equal(plans.length, 3, 'two batches, then none');
  assert.match(plans[0].prompt, /batch/);
  assert.match(plans[0].prompt, /specs\/shop\.md/);
  // Each later ask treats the tickets already planned as resolved.
  assert.match(plans[1].prompt, /01-cart\.md/);
  assert.match(plans[2].prompt, /03-checkout\.md/);

  assert.equal(h.asked.length, 1);
  const [{ question, out: shown, spawned }] = h.asked;
  assert.equal(spawned, 3, 'no batch started before the person approved');
  assert.match(shown, /1\. a cart with totals\n\s+- \.scratch\/shop\/issues\/01-cart\.md\n\s+- \.scratch\/shop\/issues\/02-totals\.md\n2\. checkout/);
  assert.match(question, /approve/i);
  const builds = h.spawn.calls.filter((c) => !c.prompt.includes('next-batch'));
  assert.equal(builds.length, 2);
  assert.match(builds[0].prompt, /01-cart\.md, \.scratch\/shop\/issues\/02-totals\.md/);
  assert.match(builds[1].prompt, /03-checkout\.md/);
  assert.match(out, /batch 1: done/);
  assert.match(out, /batch 2: done/);
});

test('when the person declines the plan, nothing builds', async () => {
  const h = harness({ spawn: planner(TWO), answer: 'n' });
  const { status, err } = await h.go(['specs/shop.md']);

  assert.equal(status, 1);
  assert.match(err, /not approved.*nothing built/is);
  assert.equal(h.spawn.calls.filter((c) => !c.prompt.includes('next-batch')).length, 0);
  assert.ok(!existsSync(join(runDir(h.top), '1')));
});

test('when the role proposes no batch, it says so and builds nothing', async () => {
  const h = harness({ spawn: planner([]) });
  const { status, out } = await h.go(['specs/shop.md']);

  assert.equal(status, 0);
  assert.match(out, /nothing to build/);
  assert.equal(h.asked.length, 0);
});

test('an approved plan of two batches builds both at once, each in its own container, and each opens a PR (A17)', async () => {
  const h = harness({ spawn: planner(TWO, () => ({ delay: 300, lines: [result('opened https://github.com/acme/shop/pull/7')] })) });
  const { status } = await h.go(['specs/shop.md']);

  assert.equal(status, 0);
  const builds = h.spawn.calls.filter((c) => !c.prompt.includes('next-batch'));
  const names = builds.map((c) => c.args[c.args.indexOf('--name') + 1]);
  assert.equal(new Set(names).size, 2, 'two containers');
  assert.equal(h.spawn.maxRunning(), 2, 'at the same time');
  for (const place of ['1', '2']) {
    const state = JSON.parse(readFileSync(join(runDir(h.top), place, 'state.json'), 'utf8'));
    assert.equal(state.stage, 'done');
    assert.equal(state.pr, 'https://github.com/acme/shop/pull/7');
  }
});

test('--parallel 1 builds one batch at a time', async () => {
  const h = harness({ spawn: planner(TWO, () => ({ delay: 100 })) });
  const { status } = await h.go(['specs/shop.md', '--parallel', '1']);

  assert.equal(status, 0);
  assert.equal(h.spawn.maxRunning(), 1);
});

test('--parallel takes a positive number', async () => {
  const h = harness();
  const { status, err } = await h.go(['specs/shop.md', '--parallel', 'two']);

  assert.equal(status, 2);
  assert.match(err, /usage/);
});

test("each batch's place in the plan, stage and cycle can be read from the run folder while it runs", async () => {
  let seen;
  const build = (prompt) =>
    prompt.includes('01-cart')
      ? {
          delay: 0,
          lines: [tool('Skill', { skill: 'build' }), tool('Skill', { skill: 'implement' }), ...recorded('fail', 'aaa111'), tool('Skill', { skill: 'code-review' })],
        }
      : { delay: 1500, lines: [] };
  const h = harness({ spawn: planner(TWO, build) });
  const going = h.go(['specs/shop.md']);
  // Read batch 1's state once it has its first cycle, while batch 2 is still running.
  const state = (place) => {
    try {
      return JSON.parse(readFileSync(join(runDir(h.top), place, 'state.json'), 'utf8'));
    } catch {
      return {};
    }
  };
  while (state('1').stage !== 'done') await new Promise((resolve) => setTimeout(resolve, 10));
  seen = state('1');
  const second = state('2');
  await going;

  assert.equal(seen.place, 1);
  assert.equal(seen.of, 2);
  assert.deepEqual(seen.items, TWO[0].tickets);
  assert.equal(seen.cycle, 1);
  assert.deepEqual(seen.findings, { aaa111: { verdict: 'fail', file: 'code/.factory/before-pr/aaa111.md' } });
  assert.equal(second.stage, 'building');
  const journal = readFileSync(join(runDir(h.top), '1', 'journal.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.deepEqual(journal.map((e) => e.event), ['queued', 'started', 'stage', 'stage', 'cycle', 'stage', 'done']);
  assert.deepEqual(journal.filter((e) => e.event === 'stage').map((e) => e.stage), ['build', 'implement', 'code-review']);
});

test('a batch unclean after five cycles ends blocked and its container is stopped, and the others go on', async () => {
  const build = (prompt) =>
    prompt.includes('01-cart')
      ? { lines: ['abcde', 'bcdef', 'cdefa', 'defab', 'efabc', 'fabcd'].flatMap((c) => recorded('fail', c)) }
      : { lines: [result('opened https://github.com/acme/shop/pull/8')] };
  const h = harness({ spawn: planner(TWO, build) });
  const { status, out, err } = await h.go(['specs/shop.md']);

  assert.equal(status, 1);
  const blocked = JSON.parse(readFileSync(join(runDir(h.top), '1', 'state.json'), 'utf8'));
  assert.equal(blocked.stage, 'blocked');
  assert.equal(blocked.cycle, 5, 'not tried again');
  assert.match(blocked.reason, /5 cycles/);
  const stop = h.exec.calls.find((c) => c.args[0] === 'stop');
  assert.ok(stop && stop.args[1].endsWith('-1'), 'its container is stopped');
  const other = JSON.parse(readFileSync(join(runDir(h.top), '2', 'state.json'), 'utf8'));
  assert.equal(other.stage, 'done');
  assert.match(out, /batch 2: done/);
  assert.match(err, /batch 1: blocked/);
});

test('a batch that passes within five cycles is done', async () => {
  const build = () => ({ lines: [...recorded('fail', 'aaa'), ...recorded('pass', 'bbb'), result('opened https://github.com/acme/shop/pull/9')] });
  const h = harness({ spawn: planner([TWO[1]], build) });
  const { status } = await h.go(['specs/shop.md']);

  assert.equal(status, 0);
  const state = JSON.parse(readFileSync(join(runDir(h.top), '1', 'state.json'), 'utf8'));
  assert.equal(state.stage, 'done');
  assert.equal(state.cycle, 2);
  assert.equal(state.findings.bbb.verdict, 'pass');
});

test('the plan is kept in the run folder', async () => {
  const h = harness({ spawn: planner(TWO) });
  await h.go(['specs/shop.md']);

  const plan = JSON.parse(readFileSync(join(runDir(h.top), 'plan.json'), 'utf8'));
  assert.equal(plan.spec, 'specs/shop.md');
  assert.deepEqual(plan.batches.map((b) => b.items), TWO.map((b) => b.tickets));
  assert.ok(existsSync(join(runDir(h.top), 'plan', 'next-batch-1.jsonl')), "the role's sessions have transcripts");
});

test("a next-batch session that fails stops the run before any batch, pointing at its transcript", async () => {
  const h = harness({ spawn: fakeSpawn((prompt) => (prompt.includes('next-batch') ? { status: 1 } : {})) });
  const { status, err } = await h.go(['specs/shop.md']);

  assert.equal(status, 1);
  assert.match(err, /next-batch.*next-batch-1\.jsonl/s);
  assert.equal(h.asked.length, 0);
});

// A question blocks only its batch; `factory answer` resumes it (decision 26)

const QUESTION = result('The cart needs a decision.\n\nquestion: should an empty cart show the totals row?');

test('a question from the pack\'s implement blocks only its batch, and the run reports the question (A18)', async () => {
  const build = (prompt) =>
    prompt.includes('01-cart') ? { lines: [tool('Skill', { skill: 'implement' }), QUESTION] } : { lines: [result('opened https://github.com/acme/shop/pull/8')] };
  const h = harness({ spawn: planner(TWO, build) });
  const { status, out, err } = await h.go(['specs/shop.md']);

  assert.equal(status, 1);
  const blocked = JSON.parse(readFileSync(join(runDir(h.top), '1', 'state.json'), 'utf8'));
  assert.equal(blocked.stage, 'blocked');
  assert.equal(blocked.question, 'should an empty cart show the totals row?');
  assert.match(err, /batch 1: blocked.*should an empty cart show the totals row\?/s);
  assert.match(err, /factory answer 2026-12-01T09-30-00\/1/);
  assert.ok(!h.exec.calls.some((c) => c.args[0] === 'stop'), 'its container exited on its own');
  assert.match(out, /batch 2: done/);
  const journal = readFileSync(join(runDir(h.top), '1', 'journal.jsonl'), 'utf8');
  assert.match(journal, /"event":"blocked".*totals row/);
});

/** Builds where batch 1 asks its question until it's answered, and every other session opens a PR. */
const askingFirst = (prompt) =>
  prompt.includes('01-cart') && !prompt.includes('resuming') ? { lines: [tool('Skill', { skill: 'implement' }), QUESTION] } : { lines: [result('opened https://github.com/acme/shop/pull/9')] };

test('after factory answer, the batch goes on from where it stopped in a fresh container, and reaches a PR', async () => {
  const h = harness({ spawn: planner(TWO, askingFirst) });
  await h.go(['specs/shop.md']);
  const clones = h.git.calls.filter((a) => a[0] === 'clone').length;
  const { status, out } = await h.answer(['2026-12-01T09-30-00/1', 'yes,', 'show', 'it']);

  assert.equal(status, 0);
  const resumed = h.spawn.calls.at(-1);
  const dir = join(runDir(h.top), '1');
  assert.match(resumed.prompt, /should an empty cart show the totals row\?/);
  assert.match(resumed.prompt, /yes, show it/);
  assert.match(resumed.prompt, new RegExp(`${join(dir, 'journal.jsonl')}`));
  assert.match(resumed.prompt, /implement/, 'the stage it stopped in');
  assert.ok(resumed.args.includes(`${dir}:${dir}`), 'on the same batch folder');
  assert.equal(h.git.calls.filter((a) => a[0] === 'clone').length, clones, 'its code as it left it, not a new clone');
  const state = JSON.parse(readFileSync(join(dir, 'state.json'), 'utf8'));
  assert.equal(state.stage, 'done');
  assert.equal(state.pr, 'https://github.com/acme/shop/pull/9');
  assert.equal(state.question, undefined);
  assert.ok(existsSync(join(dir, 'answer-1.jsonl')), 'its own transcript, next to the first');
  const events = readFileSync(join(dir, 'journal.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.deepEqual(events.slice(-4).map((e) => e.event), ['blocked', 'answered', 'done', 'ended'], 'its PR then watched until merged');
  assert.equal(events.at(-3).answer, 'yes, show it');
  assert.match(out, /batch 1: done, https:\/\/github\.com\/acme\/shop\/pull\/9/);
  assert.match(readFileSync(join(runDir(h.top), 'digest.md'), 'utf8'), /1\/answer-1/, "the answered batch's session is in the run's digest");
});

test('factory answer with only a place answers that batch of the latest run, asking the person for the answer', async () => {
  const h = harness({ spawn: fakeSpawn(askingFirst), answer: 'no' });
  await h.go();
  const { status } = await h.answer(['1']);

  assert.equal(status, 0);
  const { question } = h.asked.at(-1);
  assert.match(question, /should an empty cart show the totals row\?/);
  assert.match(h.spawn.calls.at(-1).prompt, /answer: no/i);
});

test('factory answer refuses a batch that has no question waiting', async () => {
  const h = harness({ spawn: planner([TWO[0]]) });
  await h.go(['specs/shop.md']);
  const spawned = h.spawn.calls.length;
  const { status, err } = await h.answer(['2026-12-01T09-30-00/1', 'yes']);

  assert.equal(status, 1);
  assert.match(err, /no question/);
  assert.equal(h.spawn.calls.length, spawned);
});

test('factory answer names the batches it can answer when the batch is not found', async () => {
  const h = harness();
  const { status, err } = await h.answer(['7', 'yes']);

  assert.equal(status, 1);
  assert.match(err, /no batch 7/);
});

// Paused runs: a usage limit pauses the batches, and `factory run --resume` continues them

/** Claude Code's events when the account hits its usage limit, resetting at `resetsAt` (epoch seconds). */
const limitHit = (resetsAt) => [
  JSON.stringify({ type: 'rate_limit_event', rate_limit_info: { status: 'rejected', resetsAt, rateLimitType: 'five_hour' } }),
  JSON.stringify({ type: 'result', subtype: 'success', is_error: true, result: `Claude AI usage limit reached|${resetsAt}` }),
];
const RESETS = 1796134200; // 2026-12-01T14:10:00Z

const readState = (top, place) => JSON.parse(readFileSync(join(runDir(top), place, 'state.json'), 'utf8'));

test('a usage limit pauses the batch, starts nothing new, and says when the limit resets', async () => {
  const build = (prompt) =>
    prompt.includes('01-cart')
      ? { lines: [tool('Skill', { skill: 'build' }), tool('Skill', { skill: 'implement' }), ...recorded('fail', 'aaa111'), tool('Skill', { skill: 'code-review' }), ...limitHit(RESETS)], status: 1 }
      : { lines: [result('opened https://github.com/acme/shop/pull/8')] };
  const h = harness({ spawn: planner(TWO, build) });
  const { status, out } = await h.go(['specs/shop.md', '--parallel', '1']);

  assert.equal(status, 1);
  const paused = readState(h.top, '1');
  assert.equal(paused.stage, 'paused');
  assert.equal(paused.resets, '2026-12-01T14:10:00.000Z');
  assert.equal(paused.cycle, 1, 'a pause is not a cycle');
  assert.equal(readState(h.top, '2').stage, 'queued', 'nothing new starts');
  assert.equal(h.spawn.calls.filter((c) => !c.prompt.includes('next-batch')).length, 1);
  assert.match(out, /usage limit.*2026-12-01T14:10:00\.000Z/s);
  assert.match(out, /factory run --resume/);
  assert.ok(existsSync(join(runDir(h.top), 'digest.md')), 'a paused run writes its digest');
});

test('the reset time also reads from the limit message alone', async () => {
  const h = harness({ spawn: printing([result("You've hit your limit · resets 3pm (Europe/Amsterdam)")], 1) });
  const { status, out } = await h.go();

  assert.equal(status, 1);
  assert.equal(readState(h.top, '1').resets, '3pm (Europe/Amsterdam)');
  assert.match(out, /3pm \(Europe\/Amsterdam\)/);
});

test('factory run --resume continues each paused batch from its journal in a fresh container, without redoing finished stages (A20)', async () => {
  const top = checkout();
  let limited = true;
  const build = (prompt) => {
    if (prompt.includes('03-checkout')) return { lines: [result('opened https://github.com/acme/shop/pull/8')] };
    if (limited) return { lines: [tool('Skill', { skill: 'build' }), tool('Skill', { skill: 'implement' }), ...recorded('fail', 'aaa111'), tool('Skill', { skill: 'code-review' }), ...limitHit(RESETS)], status: 1 };
    return { lines: [...recorded('fail', 'aaa111'), tool('Skill', { skill: 'open-pr' }), ...recorded('pass', 'bbb222'), result('opened https://github.com/acme/shop/pull/7')] };
  };
  const first = harness({ top, spawn: planner(TWO, build) });
  await first.go(['specs/shop.md', '--parallel', '1']);

  limited = false;
  const h = harness({ top, spawn: planner([], build) });
  const { status, out } = await h.go(['--resume']);

  assert.equal(status, 0);
  assert.equal(h.asked.length, 0, 'the plan was approved already');
  assert.ok(!h.spawn.calls.some((c) => c.prompt.includes('next-batch')), 'no new plan');
  assert.ok(!h.git.calls.some((a) => a[0] === 'clone' && a.at(-1) === join(runDir(top), '1', 'code')), "the batch's clone is kept, with its commits");
  const resumed = h.spawn.calls.find((c) => c.prompt.includes('01-cart'));
  assert.match(resumed.prompt, /paused/);
  assert.match(resumed.prompt, /build, implement/, 'the stages it finished, from its journal');
  assert.match(resumed.prompt, /code-review/, 'the stage it stopped in');
  assert.match(resumed.prompt, /aaa111/, 'its before-PR findings so far');
  const state = readState(top, '1');
  assert.equal(state.stage, 'done');
  assert.equal(state.pr, 'https://github.com/acme/shop/pull/7');
  assert.equal(state.cycle, 2, 'the pause added no cycle, nor did re-recording a commit already checked');
  assert.ok(existsSync(join(runDir(top), '1', 'build.jsonl')) && existsSync(join(runDir(top), '1', 'resume-1.jsonl')), 'each session keeps its transcript');
  assert.equal(readState(top, '2').stage, 'done', 'the batch that never started builds too');
  assert.match(out, /batch 1: resuming/);
  const journal = readFileSync(join(runDir(top), '1', 'journal.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l).event);
  assert.ok(journal.includes('paused') && journal.indexOf('resumed') > journal.indexOf('paused'));
  assert.match(readFileSync(join(runDir(top), 'digest.md'), 'utf8'), /1\/resume-1/, "the resumed run's digest holds the resumed session");
});

test('factory run --resume with nothing paused says so and starts nothing', async () => {
  const h = harness();
  await h.go();
  const again = harness({ top: h.top });
  const { status, err } = await again.go(['--resume']);

  assert.equal(status, 1);
  assert.match(err, /no paused run/);
  assert.deepEqual(again.spawn.calls, []);
});

test("when the run ends it writes the digest of its sessions' transcripts, without calling an agent", async () => {
  const build = () => ({ lines: [tool('Bash', { command: 'npm test' }, 'a'), tool('Bash', { command: 'npm test' }, 'b'), tool('Bash', { command: 'npm test' }, 'c'), result('opened https://github.com/acme/shop/pull/7')] });
  const h = harness({ spawn: planner([TWO[1]], build) });
  const { status } = await h.go(['specs/shop.md']);

  assert.equal(status, 0);
  assert.equal(h.spawn.calls.length, 3, 'two planning sessions and the batch: no agent after them');
  const digest = readFileSync(join(runDir(h.top), 'digest.md'), 'utf8');
  assert.match(digest, /1\/build: Bash `npm test`, 3 times/);
  assert.match(digest, /plan\/next-batch-1: invoked none/);
});

test('a run whose plan fails still writes its digest', async () => {
  const h = harness({ spawn: fakeSpawn((prompt) => (prompt.includes('next-batch') ? { status: 1 } : {})) });
  await h.go(['specs/shop.md']);

  assert.ok(existsSync(join(runDir(h.top), 'digest.md')));
});

// Babysit passes: the run polls each of its PRs, and starts one pass per new event (decision 27)

const PR = 'https://github.com/acme/shop/pull/7';
const opening = () => ({ lines: [result(`opened ${PR}`)] });
const QUIET = { updatedAt: '2026-12-01T09:29:00Z' };
const IDLE = { updatedAt: '2026-12-01T08:00:00Z' };
const passes = (h) => h.spawn.calls.filter((c) => c.prompt.includes('babysit'));

test('no container runs while none of the run\'s PRs has a new event, until the PR goes idle', async () => {
  const gh = github([QUIET, QUIET, IDLE]);
  const h = harness({ gh, spawn: fakeSpawn(opening) });
  const { status, out } = await h.go();

  assert.equal(status, 0);
  assert.equal(h.spawn.calls.length, 1, 'only the build');
  assert.equal(gh.polls(), 3);
  assert.equal(h.waits.length, 2, 'it waits between polls');
  const pr = h.exec.calls.find((c) => c.program === 'gh');
  assert.equal(pr.options.env.GH_TOKEN, GITHUB_TOKEN, "polled with the run's GitHub token");
  const state = JSON.parse(readFileSync(join(runDir(h.top), '1', 'state.json'), 'utf8'));
  assert.equal(state.ended, 'idle');
  assert.match(out, /batch 1: .*pull\/7 is idle/);
});

test('a PR that falls behind the default branch gets one pass that merges the default branch in, without force-pushing (A21)', async () => {
  const gh = github([{ behind: 3 }, { behind: 3 }, { head: 'bbb222', ...QUIET }, IDLE]);
  const h = harness({ gh, spawn: fakeSpawn((prompt) => (prompt.includes('babysit') ? { lines: [result('babysit: #7 open\ndid: merged main in, ccc333\nasks: none\nnext: wait')] } : opening())) });
  const { status, out } = await h.go();

  assert.equal(status, 0);
  const [pass] = passes(h);
  assert.equal(passes(h).length, 1, 'the same event starts no second pass');
  assert.match(pass.prompt, /one pass over https:\/\/github\.com\/acme\/shop\/pull\/7/);
  assert.match(pass.prompt, /3 commit\(s\) behind main/);
  assert.match(pass.prompt, /Never force-push.*merged in/s);
  const dir = join(runDir(h.top), '1');
  assert.ok(pass.args.includes(`${dir}:${dir}`), "in a fresh container on the batch's own folder");
  assert.equal(pass.args[pass.args.indexOf('--name') + 1], 'factory-2026-12-01t09-30-00-1-babysit-1');
  assert.ok(existsSync(join(dir, 'babysit-1.jsonl')), 'its own transcript');
  assert.match(out, /batch 1: babysitting .*pull\/7 \(the branch is 3 commit\(s\) behind main\)/);
  assert.match(readFileSync(join(dir, 'journal.jsonl'), 'utf8'), /"event":"babysat"/);
});

test('a failing check gets a pass that fixes it and updates the evidence, and fails again on a new head get another', async () => {
  const failing = (head) => ({ head, checks: [{ __typename: 'CheckRun', workflowName: 'CI', name: 'check', status: 'COMPLETED', conclusion: 'FAILURE' }] });
  const gh = github([failing('aaa111'), failing('aaa111'), failing('bbb222'), IDLE]);
  const h = harness({ gh, spawn: fakeSpawn((prompt) => (prompt.includes('babysit') ? { lines: [result('babysit: #7 open\nasks: none')] } : opening())) });
  const { status } = await h.go();

  assert.equal(status, 0);
  assert.deepEqual(passes(h).map((p) => p.prompt.match(/the check CI \/ check fails on (\w+)/)?.[1]), ['aaa111', 'bbb222']);
  assert.match(passes(h)[0].prompt, /Run the babysit skill/, "babysit's pass fixes, reruns the before-PR checkpoint and updates the evidence");
});

test('new comments start a pass, and babysit\'s own replies and handled comments do not', async () => {
  const gh = github([{ comments: ['comment/5', 'review-comment/6'] }, { comments: ['comment/5', 'review-comment/6'] }, IDLE]);
  const h = harness({ gh, spawn: fakeSpawn((prompt) => (prompt.includes('babysit') ? { lines: [result('asks: none')] } : opening())) });
  await h.go();

  assert.equal(passes(h).length, 1);
  assert.match(passes(h)[0].prompt, /comment\/5.*review-comment\/6/s);
  const list = h.exec.calls.find((c) => c.program === 'gh' && c.args.includes('repos/acme/shop/issues/7/comments'));
  assert.match(list.args.at(-1), /babysit handled/, 'marked replies are filtered out');
});

const ASKS = result('babysit: #7 open\ndid: nothing\nasks: comment/5 asks why the cart is not a separate service; that is the design\nnext: wait');

test('a design question on the PR blocks it and is reported, with no change pushed', async () => {
  const gh = github([{ comments: ['comment/5'] }]);
  const h = harness({ gh, spawn: fakeSpawn((prompt) => (prompt.includes('babysit') ? { lines: [ASKS] } : opening())) });
  const { status, err } = await h.go();

  assert.equal(status, 1);
  assert.equal(passes(h).length, 1, 'no pass after it blocks');
  assert.match(passes(h)[0].prompt, /questions the design, the spec or the scope.*push nothing/s);
  const state = JSON.parse(readFileSync(join(runDir(h.top), '1', 'state.json'), 'utf8'));
  assert.equal(state.stage, 'blocked');
  assert.match(state.question, /why the cart is not a separate service/);
  assert.match(err, /batch 1: blocked on a question on .*pull\/7: comment\/5 asks why the cart/);
  assert.match(err, /factory answer 2026-12-01T09-30-00\/1/);
});

test('factory answer resumes a PR blocked on a design question with a babysit pass, then goes on watching it', async () => {
  const gh = github([{ comments: ['comment/5'] }, { comments: ['comment/5'] }, { state: 'MERGED' }]);
  const h = harness({ gh, spawn: fakeSpawn((prompt) => (prompt.includes("person's answer") ? { lines: [result('asks: none')] } : prompt.includes('babysit') ? { lines: [ASKS] } : opening())) });
  await h.go();
  const { status, out } = await h.answer(['2026-12-01T09-30-00/1', 'keep', 'it', 'in', 'one']);

  assert.equal(status, 0);
  assert.equal(passes(h).length, 2, 'one pass for the comment, one with the answer');
  const resumed = passes(h)[1];
  assert.match(resumed.prompt, /one pass over .*pull\/7/);
  assert.match(resumed.prompt, /why the cart is not a separate service[\s\S]*keep it in one/);
  const dir = join(runDir(h.top), '1');
  assert.ok(existsSync(join(dir, 'answer-1.jsonl')));
  const state = JSON.parse(readFileSync(join(dir, 'state.json'), 'utf8'));
  assert.equal(state.stage, 'done');
  assert.equal(state.ended, 'merged');
  assert.match(out, /pull\/7 is merged/);
});

// Usage limits outside a build session pause the run too (decision 26)

const limitedPass = () => ({ lines: limitHit(RESETS), status: 1 });

test('a usage limit in a babysit pass pauses the run, starts nothing new, and keeps the events for --resume', async () => {
  const top = checkout();
  let limited = true;
  const respond = (prompt) => (prompt.includes('babysit') ? (limited ? limitedPass() : { lines: [result('asks: none')] }) : opening());
  const first = harness({ top, gh: github([{ comments: ['comment/5'] }]), spawn: fakeSpawn(respond) });
  const { status, out } = await first.go();

  assert.equal(status, 1);
  assert.equal(passes(first).length, 1, 'no pass after the limit');
  const paused = readState(top, '1');
  assert.equal(paused.stage, 'paused');
  assert.equal(paused.pausedIn, 'babysit');
  assert.deepEqual(paused.seen ?? [], [], 'the event is not dropped');
  assert.match(out, /usage limit.*2026-12-01T14:10:00\.000Z.*factory run --resume 2026-12-01T09-30-00/s);
  assert.ok(first.exec.calls.some((c) => c.args[0] === 'stop' && c.args[1].endsWith('babysit-1')), 'its container is stopped');

  limited = false;
  const h = harness({ top, gh: github([{ comments: ['comment/5'] }, { state: 'MERGED' }]), spawn: fakeSpawn(respond) });
  const resumed = await h.go(['--resume']);

  assert.equal(resumed.status, 0);
  assert.equal(passes(h).length, 1, 'the kept event gets its pass');
  assert.match(passes(h)[0].prompt, /comment\/5/);
  assert.equal(readState(top, '1').ended, 'merged');
});

test('after a batch pauses, no babysit pass starts, the run says so at once, and --resume watches the PRs again', async () => {
  const top = checkout();
  let limited = true;
  const build = (prompt) => {
    if (prompt.includes('babysit')) return { lines: [result('asks: none')] };
    if (prompt.includes('01-cart') && limited) return { lines: limitHit(RESETS), status: 1, delay: 100 };
    return { lines: [result(`opened ${PR}`)] };
  };
  const gh = github([{ comments: ['comment/5'] }]);
  const first = harness({ top, gh, spawn: planner(TWO, build) });
  const { status, out } = await first.go(['specs/shop.md']);

  assert.equal(status, 1);
  assert.equal(passes(first).length, 0, 'nothing new starts after the pause');
  assert.equal(first.waits.length, 0, 'the run does not keep polling');
  assert.match(out, /factory run --resume/);
  assert.equal(readState(top, '2').stage, 'done');

  limited = false;
  const h = harness({ top, gh: github([{ comments: ['comment/5'] }, { state: 'MERGED' }]), spawn: planner([], build) });
  const resumed = await h.go(['--resume']);

  assert.equal(resumed.status, 0);
  assert.equal(readState(top, '2').ended, 'merged', "the PR done before the pause is watched again");
  assert.ok(passes(h).length >= 1);
});

test('a usage limit while planning pauses the run, and --resume goes on planning, then asks for approval', async () => {
  const top = checkout();
  let limited = true;
  let asked = 0;
  const respond = (prompt) => {
    if (!prompt.includes('next-batch')) return { lines: [result(`opened ${PR}`)] };
    if (asked === 1 && limited) return { lines: limitHit(RESETS), status: 1 };
    const next = TWO[asked++];
    return { lines: [next ? proposal(next.tickets, next.description) : NONE] };
  };
  const first = harness({ top, spawn: fakeSpawn(respond) });
  const { status, out, err } = await first.go(['specs/shop.md']);

  assert.equal(status, 1);
  assert.equal(first.asked.length, 0, 'no approval asked of a plan half made');
  assert.doesNotMatch(err, /nothing built/);
  assert.match(out, /usage limit.*2026-12-01T14:10:00\.000Z.*factory run --resume/s);

  limited = false;
  const h = harness({ top, spawn: fakeSpawn(respond) });
  const resumed = await h.go(['--resume']);

  assert.equal(resumed.status, 0);
  const plans = h.spawn.calls.filter((c) => c.prompt.includes('next-batch'));
  assert.equal(plans.length, 2, 'it asks for batch 2, then none');
  assert.match(plans[0].prompt, /01-cart\.md/, 'the batch planned before the pause counts as planned');
  assert.equal(h.asked.length, 1);
  assert.equal(readState(top, '1').stage, 'done');
  assert.equal(readState(top, '2').stage, 'done');
});

test('factory answer leaves a babysit-blocked batch blocked when its pass fails', async () => {
  const gh = github([{ comments: ['comment/5'] }]);
  const h = harness({ gh, spawn: fakeSpawn((prompt) => (prompt.includes("person's answer") ? { status: 1 } : prompt.includes('babysit') ? { lines: [ASKS] } : opening())) });
  await h.go();
  const { status } = await h.answer(['2026-12-01T09-30-00/1', 'keep', 'it']);

  assert.equal(status, 1);
  assert.notEqual(readState(h.top, '1').stage, 'done');
});

// Readiness: its findings warn before a run, and never stop one (decision 23)

test('readiness findings print as warnings before any container starts, and the run goes on', async () => {
  const h = harness();
  const { status, err } = await h.go();

  assert.equal(status, 0);
  assert.match(err, /readiness.*no GLOSSARY\.md/s);
  assert.equal(h.spawn.calls.length, 1, 'the batch still built');
});
