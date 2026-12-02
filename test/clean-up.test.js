import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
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
          [`worktree ${at(w.branch)}`, 'HEAD def', `branch refs/heads/${w.branch}`, ...(w.locked ? [`locked ${w.locked}`] : []),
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
function cleanUpIn(r, args = [], cwd = r.top) {
  let out = '';
  const status = cleanUp(args, { cwd, env: {}, git: r.git, gh: r.gh, run: r.run, out: (s) => (out += s), err: (s) => (out += s) });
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
