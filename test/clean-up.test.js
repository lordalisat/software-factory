import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { validManifest } from './fixtures.js';
import { cleanUp } from '../src/clean-up.js';

/**
 * A fake repo for `factory clean-up`: a main checkout in a temp folder with `factory.yaml`, and `worktrees` under
 * `.claude/worktrees/<branch>`, each `{ branch, merged: 'ancestor' | 'pr' | false, locked, dirty, missing }`.
 * `branches` are local branches no worktree has: `{ name, gone, merged }`. `main` is the main checkout's state.
 * It answers git and gh as they would, and records every command that changes something in `changes`.
 */
function repo({ worktrees = [], branches = [], main = {}, manifest = validManifest } = {}) {
  const top = mkdtempSync(join(tmpdir(), 'clean-up-'));
  writeFileSync(join(top, 'factory.yaml'), manifest);
  const at = (b) => join(top, '.claude', 'worktrees', b);
  for (const w of worktrees) {
    if (w.missing) continue;
    mkdirSync(at(w.branch), { recursive: true });
    writeFileSync(join(at(w.branch), 'factory.yaml'), manifest);
  }
  const { branch: mainBranch = 'main', dirty: mainDirty = false, diverged = false } = main;
  const all = [...worktrees.map((w) => ({ name: w.branch, merged: w.merged })), ...branches];
  const tip = (name) => `tip-${name}`;
  const changes = [];
  const ran = [];

  const git = (args, dir = top) => {
    const key = args.join(' ');
    const fail = (message) => {
      throw Object.assign(new Error(`git ${key}`), { stderr: message, status: 1 });
    };
    if (key === 'rev-parse --path-format=absolute --git-common-dir') return `${join(top, '.git')}\n`;
    if (key === 'rev-parse --show-toplevel') return `${dir}\n`;
    if (key === 'symbolic-ref --short refs/remotes/origin/HEAD') return 'origin/main\n';
    if (key === 'symbolic-ref --short HEAD') return `${mainBranch}\n`;
    if (key === 'worktree list --porcelain') {
      return [
        `worktree ${top}\nHEAD abc\nbranch refs/heads/${mainBranch}\n`,
        ...worktrees.map((w) =>
          [`worktree ${at(w.branch)}`, 'HEAD def', `branch refs/heads/${w.branch}`, ...(w.locked === undefined ? [] : [w.locked ? `locked ${w.locked}` : 'locked']),
            ...(w.missing ? ['prunable gitdir file points to non-existent location'] : [])].join('\n') + '\n'),
      ].join('\n');
    }
    if (key === 'for-each-ref --format=%(refname:short)%09%(upstream:track) refs/heads') {
      return [mainBranch, ...worktrees.map((w) => w.branch)].map((b) => `${b}\t`).concat(branches.map((b) => `${b.name}\t${b.gone ? '[gone]' : ''}`)).join('\n') + '\n';
    }
    const ancestor = key.match(/^merge-base --is-ancestor (\S+) (\S+)$/);
    if (ancestor) {
      const name = ancestor[1].replace('refs/heads/', '');
      if (ancestor[2] === 'origin/main' && all.find((b) => b.name === name)?.merged === 'ancestor') return '';
      return fail('');
    }
    if (key === `rev-parse refs/heads/${args[1]?.replace('refs/heads/', '')}`) return `${tip(args[1].replace('refs/heads/', ''))}\n`;
    if (key === 'status --porcelain') {
      const w = worktrees.find((w) => at(w.branch) === dir);
      return w?.dirty ? ' M src/a.js\n' : '';
    }
    if (key === 'status --porcelain --untracked-files=no') return mainDirty ? ' M README.md\n' : '';
    if (key === 'merge --ff-only origin/main' && diverged) return fail('fatal: Not possible to fast-forward, aborting.');
    if (/^(fetch|worktree remove|branch -D|worktree prune|merge --ff-only)/.test(key)) {
      changes.push(dir === top ? key : `${key} (in ${dir})`);
      return '';
    }
    return fail(`unexpected git ${key}`);
  };
  const gh = (args) => {
    const key = args.join(' ');
    const head = key.match(/^pr list --state merged --head (\S+) --json number,headRefOid$/);
    if (head) {
      const b = all.find((b) => b.name === head[1]);
      return JSON.stringify(b?.merged === 'pr' ? [{ number: 7, headRefOid: tip(b.name) }] : b?.merged === 'pr-then-more' ? [{ number: 7, headRefOid: 'older' }] : []);
    }
    throw new Error(`unexpected gh ${key}`);
  };
  const run = (command, dir) => {
    ran.push(`${command} (in ${dir})`);
    return { status: 0, stderr: '' };
  };
  return { top, at, git, gh, run, changes, ran };
}

/** `factory clean-up <args>` from `cwd` in `r`: its exit code and what it printed. */
function cleanUpIn(r, args = [], cwd = r.top, { processes } = {}) {
  let out = '';
  const status = cleanUp(args, { cwd, env: {}, git: r.git, gh: r.gh, run: r.run, processes, out: (s) => (out += s), err: (s) => (out += s) });
  return { status, out };
}

test('a worktree whose branch is merged into the default branch is removed with its branch, after serve-stop runs in it', () => {
  const r = repo({ worktrees: [{ branch: 'feature', merged: 'ancestor' }] });

  const { status, out } = cleanUpIn(r);

  assert.equal(status, 0, out);
  assert.deepEqual(r.ran, [`./serve stop (in ${r.at('feature')})`]);
  assert.deepEqual(r.changes, ['fetch --prune origin', `worktree remove ${r.at('feature')}`, 'branch -D feature', 'worktree prune', 'merge --ff-only origin/main']);
  assert.match(out, /^removed: worktree \.claude\/worktrees\/feature and branch feature \(merged into origin\/main\), after \.\/serve stop$/m);
});

test('a squash- or rebase-merged branch counts as merged through its merged PR, at the branch tip', () => {
  const r = repo({ worktrees: [{ branch: 'squashed', merged: 'pr' }, { branch: 'more', merged: 'pr-then-more' }] });

  const { out } = cleanUpIn(r);

  assert.match(out, /^removed: worktree \.claude\/worktrees\/squashed and branch squashed \(PR #7 merged\), after \.\/serve stop$/m);
  assert.match(out, /^kept: worktree \.claude\/worktrees\/more \(branch more\): PR #7 merged, but the branch has commits after it$/m);
  assert.ok(!r.changes.some((c) => c.includes('more')), r.changes.join('\n'));
});

test('a merged worktree that is locked or has uncommitted changes is kept, with the reason, and nothing runs in it', () => {
  const r = repo({ worktrees: [{ branch: 'live', merged: 'ancestor', locked: 'claude agent' }, { branch: 'dirty', merged: 'ancestor', dirty: true }, { branch: 'wip', merged: false }] });

  const { status, out } = cleanUpIn(r);

  assert.equal(status, 0, out);
  assert.match(out, /^kept: worktree \.claude\/worktrees\/live \(branch live\): merged into origin\/main, but locked \(claude agent\), likely a running session$/m);
  assert.match(out, /^kept: worktree \.claude\/worktrees\/dirty \(branch dirty\): merged into origin\/main, but has uncommitted changes$/m);
  assert.match(out, /^kept: worktree \.claude\/worktrees\/wip \(branch wip\): not merged$/m);
  assert.deepEqual(r.ran, []);
  assert.deepEqual(r.changes, ['fetch --prune origin', 'worktree prune', 'merge --ff-only origin/main']);
});

test('the worktree clean-up runs from is kept, even when merged, and the sweep runs from any checkout', () => {
  const r = repo({ worktrees: [{ branch: 'here', merged: 'ancestor' }] });

  const { out } = cleanUpIn(r, [], r.at('here'));

  assert.match(out, /^kept: worktree \.claude\/worktrees\/here \(branch here\): merged into origin\/main, but it's this checkout: leave it, then run factory clean-up from the main checkout$/m);
  assert.ok(r.changes.includes('worktree prune'), 'it sweeps from the main checkout');
});

test('local branches gone on origin are deleted when merged, and kept when not', () => {
  const r = repo({ branches: [{ name: 'old', gone: true, merged: 'pr' }, { name: 'lost', gone: true, merged: false }, { name: 'local', gone: false, merged: 'ancestor' }] });

  const { out } = cleanUpIn(r);

  assert.match(out, /^deleted: branch old \(gone on origin, PR #7 merged\)$/m);
  assert.match(out, /^kept: branch lost: gone on origin, but not merged$/m);
  assert.ok(r.changes.includes('branch -D old'));
  assert.ok(!r.changes.some((c) => /lost|local/.test(c)), r.changes.join('\n'));
});

test('a worktree whose folder is gone is pruned and reported, as what it served may still run', () => {
  const r = repo({ worktrees: [{ branch: 'gone', merged: 'ancestor', missing: true }] });

  const { out } = cleanUpIn(r);

  assert.match(out, /^pruned: worktree \.claude\/worktrees\/gone \(branch gone\), whose folder is gone; anything it served may still run/m);
  assert.deepEqual(r.ran, []);
});

/** Write `entries` ({ id: entry }) to the main checkout's serving registry. */
function serving(r, entries) {
  mkdirSync(join(r.top, '.factory', 'serving'), { recursive: true });
  for (const [id, entry] of Object.entries(entries)) writeFileSync(join(r.top, '.factory', 'serving', `${id}.json`), JSON.stringify(entry));
}

/** Fake process signalling: records each terminate, and reports the `stubborn` PIDs alive. */
function fakeProcesses(stubborn = []) {
  const terminated = [];
  return {
    terminated,
    terminate: (pids, container) => terminated.push({ pids, container }),
    alive: (pids) => pids.filter((pid) => stubborn.includes(pid)),
  };
}

test("what serve started from a checkout that's gone is stopped from the serving registry, and its entry removed; live checkouts' entries are left alone", () => {
  const r = repo({ worktrees: [{ branch: 'live', merged: false }] });
  serving(r, {
    gone: { checkout: '.claude/worktrees/gone', pids: [101, 102] },
    boxed: { checkout: join(r.top, '.claude/worktrees/boxed'), pids: [7], container: 'abc123' },
    live: { checkout: '.claude/worktrees/live', pids: [201] },
    main: { checkout: '.', pids: [301] },
  });
  const processes = fakeProcesses();

  const { status, out } = cleanUpIn(r, [], r.top, { processes });

  assert.equal(status, 0, out);
  assert.deepEqual(processes.terminated, [{ pids: [7], container: 'abc123' }, { pids: [101, 102], container: undefined }]);
  assert.match(out, /^stopped: PIDs 101, 102, which \.claude\/worktrees\/gone served, as its folder is gone$/m);
  assert.match(out, /^stopped: PIDs 7 in container abc123, which \.claude\/worktrees\/boxed served, as its folder is gone$/m);
  assert.deepEqual(readdirSync(join(r.top, '.factory', 'serving')).sort(), ['live.json', 'main.json']);
});

test('a PID still running after SIGTERM is reported, its entry kept, and clean-up exits 1; -n only lists what it would stop', () => {
  const r = repo();
  serving(r, { gone: { checkout: '.claude/worktrees/gone', pids: [101, 102] } });

  const dry = fakeProcesses();
  const plan = cleanUpIn(r, ['-n'], r.top, { processes: dry });
  assert.deepEqual(dry.terminated, []);
  assert.match(plan.out, /^would stop: PIDs 101, 102, which \.claude\/worktrees\/gone served, as its folder is gone$/m);

  const stubborn = fakeProcesses([102]);
  const { status, out } = cleanUpIn(r, [], r.top, { processes: stubborn });
  assert.equal(status, 1, out);
  assert.match(out, /^not stopped: PIDs 102, which \.claude\/worktrees\/gone served, still run after SIGTERM: stop them by hand$/m);
  assert.deepEqual(readdirSync(join(r.top, '.factory', 'serving')), ['gone.json']);
});

test('the default branch is fast-forwarded only when the main checkout is on it and clean; otherwise it says why', () => {
  for (const [main, why] of [
    [{ branch: 'other' }, 'the main checkout is on other, not main'],
    [{ dirty: true }, 'main has uncommitted changes in the main checkout'],
    [{ diverged: true }, 'fatal: Not possible to fast-forward, aborting.'],
  ]) {
    const r = repo({ main });
    const { out } = cleanUpIn(r);
    assert.ok(out.includes(`\nnot fast-forwarded: ${why}\n`), out);
  }
  assert.match(cleanUpIn(repo()).out, /^fast-forwarded: main to origin\/main$/m);
});

test('-n prints the plan and changes nothing', () => {
  const r = repo({ worktrees: [{ branch: 'feature', merged: 'ancestor' }, { branch: 'live', merged: 'pr', locked: '' }], branches: [{ name: 'old', gone: true, merged: 'ancestor' }] });

  const { status, out } = cleanUpIn(r, ['-n']);

  assert.equal(status, 0, out);
  assert.deepEqual(r.changes, []);
  assert.deepEqual(r.ran, []);
  assert.equal(out, `clean-up -n: ${r.top}
not fetched: -n changes nothing, so this plan is against origin as last fetched
would remove: worktree .claude/worktrees/feature and branch feature (merged into origin/main), after ./serve stop
kept: worktree .claude/worktrees/live (branch live): PR #7 merged, but locked, likely a running session
would delete: branch old (gone on origin, merged into origin/main)
would fast-forward: main to origin/main
`);
});

test('a worktree whose serve-stop fails is kept, and clean-up exits 1', () => {
  const r = repo({ worktrees: [{ branch: 'feature', merged: 'ancestor' }] });
  r.run = () => ({ status: 3, stderr: 'no such process group\n' });

  const { status, out } = cleanUpIn(r);

  assert.equal(status, 1);
  assert.match(out, /^kept: worktree \.claude\/worktrees\/feature \(branch feature\): \.\/serve stop exited 3 \(no such process group\), so what it served may still run$/m);
  assert.ok(!r.changes.some((c) => c.startsWith('worktree remove')));
});

test('a project that serves nothing removes merged worktrees without running anything', () => {
  const r = repo({ worktrees: [{ branch: 'feature', merged: 'ancestor' }], manifest: validManifest.replace('  serve: ./serve\n  serve-stop: ./serve stop\n', '').replace('ui: [390, 1280]', 'ui: []') });

  const { out } = cleanUpIn(r);

  assert.deepEqual(r.ran, []);
  assert.match(out, /^removed: worktree \.claude\/worktrees\/feature and branch feature \(merged into origin\/main\)$/m);
});

test('--session runs serve-stop in this checkout and leaves scratch files to the skill', () => {
  const r = repo({ worktrees: [{ branch: 'feature', merged: false }] });

  const { status, out } = cleanUpIn(r, ['--session'], r.at('feature'));

  assert.equal(status, 0, out);
  assert.deepEqual(r.ran, [`./serve stop (in ${r.at('feature')})`]);
  assert.deepEqual(r.changes, []);
  assert.match(out, /^stopped: \.\/serve stop$/m);
  assert.match(out, /^scratch files: .*the clean-up skill removes/m);
});

test('--session with -n only says what it would run, and fails when serve-stop does', () => {
  const r = repo();
  assert.match(cleanUpIn(r, ['--session', '-n']).out, /^would run: \.\/serve stop$/m);
  assert.deepEqual(r.ran, []);

  r.run = () => ({ status: 1, stderr: '' });
  const { status, out } = cleanUpIn(r, ['--session']);
  assert.equal(status, 1);
  assert.match(out, /\.\/serve stop exited 1; what serve started may still run/);
});

test('an unknown argument prints the usage and exits 2', () => {
  const { status, out } = cleanUpIn(repo(), ['--force']);
  assert.equal(status, 2);
  assert.match(out, /usage: factory clean-up \[--session\] \[-n\]/);
});

test('with no worktree or branch to remove, clean-up and clean-up -n say so', () => {
  for (const args of [[], ['-n']]) {
    const r = repo({ worktrees: [{ branch: 'wip' }] });
    assert.match(cleanUpIn(r, args).out, /^nothing to remove: no worktree or branch is merged$/m, args.join(' '));
  }
  assert.doesNotMatch(cleanUpIn(repo({ worktrees: [{ branch: 'feature', merged: 'ancestor' }] })).out, /nothing to remove/);
});
