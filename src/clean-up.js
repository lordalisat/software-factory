// `factory clean-up`: what the clean-up skill runs. `--session` stops what this checkout served; with no flag it is
// the sweep after a merge: it removes the worktrees and branches whose work is merged, running serve-stop in each
// worktree first, and fast-forwards the default branch. It never deletes unmerged work. The run contract's serve-stop
// stops what serve started, from the checkout it runs in; the only processes clean-up signals itself are those a serve
// recorded in the serving registry, once the checkout that served them is gone.

import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fail as failWith } from './fail.js';
import { gitIn } from './git.js';
import { ghIn } from './gh.js';
import { MANIFEST, readManifest } from './manifest.js';
import { containerRuntime } from './run-session.js';

/** The serving registry, in the main checkout: `<id>.json` per serve, `{ checkout, pids, container? }`. */
export const SERVING = join('.factory', 'serving');

export const USAGE = 'usage: factory clean-up [--session] [-n]';

/** Run `command` in a shell in `dir`: its exit status and stderr. */
function runCommand(command, dir) {
  const done = spawnSync('sh', ['-c', command], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'ignore', 'pipe'] });
  return { status: done.status ?? 1, stderr: done.stderr ?? '' };
}

const why = (error) => `${error.stderr ?? ''}`.trim() || error.message;

const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/**
 * Real process signalling: `terminate(pids, container)` sends SIGTERM and gives them up to five seconds to exit;
 * `alive(pids, container)` returns those still running. PIDs in a container are signalled there, through the runtime.
 */
function realProcesses(env) {
  const exec = (program, argv) => spawnSync(program, argv, { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const signal = (pid, sig, container) => {
    if (container) {
      const runtime = containerRuntime({ exec, env })?.runtime;
      return runtime ? exec(runtime, ['exec', container, 'kill', `-${sig}`, `${pid}`]).status === 0 : false;
    }
    try {
      process.kill(pid, sig);
      return true;
    } catch (error) {
      return error.code === 'EPERM';
    }
  };
  const alive = (pids, container) => pids.filter((pid) => signal(pid, 0, container));
  return {
    alive,
    terminate(pids, container) {
      for (const pid of pids) signal(pid, container ? 'TERM' : 'SIGTERM', container);
      for (let i = 0; i < 50 && alive(pids, container).length; i++) pause(100);
    },
  };
}

/**
 * Run `factory clean-up <args>`. Returns the exit code; writes the report through `out`.
 * `git(args, dir)` returns git's stdout in `dir` (the checkout `cwd` by default) and throws when git fails;
 * `gh(args)` returns gh's stdout; `run(command, dir)` runs a run contract command in `dir`, returning `{ status, stderr }`;
 * `processes` signals what the serving registry records (see `realProcesses`). Each defaults to the real one; tests pass fakes.
 */
export function cleanUp(args, { cwd, env, git = (a, dir = cwd) => gitIn(dir)(a), gh = ghIn(cwd, env), run = runCommand, processes = realProcesses(env), out, err }) {
  const fail = (message, code) => failWith(err, message, code);
  if (args.some((a) => !['--session', '-n'].includes(a))) return fail(USAGE, 2);
  const dry = args.includes('-n');
  try {
    return args.includes('--session') ? session({ cwd, git, run, dry, out, fail }) : sweep({ cwd, git, gh, run, processes, dry, out });
  } catch (error) {
    return fail(`clean-up stopped: ${error.message.startsWith('git ') || error.message.startsWith('gh ') ? `${error.message.split('\n')[0]}: ` : ''}${why(error)}`);
  }
}

/** The run contract's serve-stop for the checkout at `dir`, or undefined when it serves nothing. */
function serveStop(dir) {
  const run = readManifest(dir).manifest?.run;
  return run?.serve ? run['serve-stop'] : undefined;
}

/** `--session`: run serve-stop in this checkout when the manifest has serve. Scratch files are the skill's. */
function session({ cwd, git, run, dry, out, fail }) {
  const top = git(['rev-parse', '--show-toplevel'], cwd).trim();
  const stop = serveStop(top);
  if (!stop) out(`nothing to stop: ${MANIFEST} has no run.serve\n`);
  else if (dry) out(`would run: ${stop}\n`);
  else {
    const { status, stderr } = run(stop, top);
    if (status !== 0) return fail(`${stop} exited ${status}${stderr.trim() ? `: ${stderr.trim()}` : ''}; what serve started may still run`);
    out(`stopped: ${stop}\n`);
  }
  out("scratch files: not the command's; the clean-up skill removes the ones the session made\n");
  return 0;
}

/** The worktrees `git worktree list --porcelain` lists: `{ path, branch, locked, prunable }` each, the main checkout first. */
function worktrees(git, top) {
  return git(['worktree', 'list', '--porcelain'], top).trim().split(/\n\n+/).map((block) => {
    const lines = block.split('\n');
    const field = (name) => {
      const line = lines.find((l) => l === name || l.startsWith(`${name} `));
      return line === undefined ? undefined : line.slice(name.length + 1);
    };
    return { path: field('worktree'), branch: field('branch')?.replace(/^refs\/heads\//, ''), locked: field('locked'), prunable: field('prunable') !== undefined };
  });
}

/** The after-merge sweep, from any checkout of the repo at `cwd`. */
function sweep({ cwd, git, gh, run, processes, dry, out }) {
  const top = dirname(git(['rev-parse', '--path-format=absolute', '--git-common-dir'], cwd).trim());
  const inMain = (args) => git(args, top);
  const base = inMain(['symbolic-ref', '--short', 'refs/remotes/origin/HEAD']).trim();
  const defaultBranch = base.replace(/^origin\//, '');
  const would = (done, plan) => (dry ? plan : done);
  const name = (path) => (path.startsWith(`${top}/`) ? relative(top, path) : path);
  const lines = [];
  const say = (line) => lines.push(line);
  let failed = false;

  if (dry) say(`not fetched: -n changes nothing, so this plan is against origin as last fetched`);
  else inMain(['fetch', '--prune', 'origin']);

  /** Why `branch`'s work is merged, or undefined when it isn't (or only partly is). */
  const merged = (branch) => {
    try {
      inMain(['merge-base', '--is-ancestor', `refs/heads/${branch}`, base]);
      return `merged into ${base}`;
    } catch {
      // Not an ancestor: a squash or rebase merge shows only as a merged PR.
    }
    const prs = JSON.parse(gh(['pr', 'list', '--state', 'merged', '--head', branch, '--json', 'number,headRefOid']) || '[]');
    if (!prs.length) return undefined;
    const tip = inMain(['rev-parse', `refs/heads/${branch}`]).trim();
    const pr = prs.find(({ headRefOid }) => headRefOid === tip || ancestorOf(inMain, tip, headRefOid));
    return pr ? `PR #${pr.number} merged` : { after: prs[0].number };
  };

  const [main, ...others] = worktrees(git, top);
  const here = git(['rev-parse', '--show-toplevel'], cwd).trim();
  const removed = new Set();
  for (const w of others) {
    const label = `worktree ${name(w.path)}${w.branch ? ` (branch ${w.branch})` : ''}`;
    if (w.prunable) {
      say(`${would('pruned', 'would prune')}: ${label}, whose folder is gone; anything it served may still run: stop it by hand, unless its serve recorded it in ${SERVING}`);
      continue;
    }
    if (!w.branch) {
      say(`kept: ${label}: detached HEAD, no branch to check`);
      continue;
    }
    const done = merged(w.branch);
    if (typeof done !== 'string') {
      say(`kept: ${label}: ${done ? `PR #${done.after} merged, but the branch has commits after it` : 'not merged'}`);
      continue;
    }
    if (w.locked !== undefined) {
      say(`kept: ${label}: ${done}, but locked${w.locked ? ` (${w.locked})` : ''}, likely a running session`);
      continue;
    }
    if (git(['status', '--porcelain'], w.path).trim()) {
      say(`kept: ${label}: ${done}, but has uncommitted changes`);
      continue;
    }
    if (w.path === here) {
      say(`kept: ${label}: ${done}, but it's this checkout: leave it, then run factory clean-up from the main checkout`);
      continue;
    }
    const stop = serveStop(w.path);
    const after = stop ? `, after ${stop}` : '';
    if (dry) {
      say(`would remove: worktree ${name(w.path)} and branch ${w.branch} (${done})${after}`);
      removed.add(w.branch);
      continue;
    }
    if (stop) {
      const { status, stderr } = run(stop, w.path);
      if (status !== 0) {
        failed = true;
        say(`kept: ${label}: ${stop} exited ${status}${stderr.trim() ? ` (${stderr.trim()})` : ''}, so what it served may still run`);
        continue;
      }
    }
    try {
      inMain(['worktree', 'remove', w.path]);
      inMain(['branch', '-D', w.branch]);
    } catch (error) {
      failed = true;
      say(`kept: ${label}: ${why(error)}`);
      continue;
    }
    removed.add(w.branch);
    say(`removed: worktree ${name(w.path)} and branch ${w.branch} (${done})${after}`);
  }

  const checkedOut = new Set([main, ...others].map((w) => w.branch));
  const gone = inMain(['for-each-ref', '--format=%(refname:short)%09%(upstream:track)', 'refs/heads'])
    .split('\n').map((l) => l.split('\t')).filter(([b, track]) => b && track === '[gone]' && !checkedOut.has(b)).map(([b]) => b);
  for (const branch of gone) {
    const done = merged(branch);
    if (typeof done !== 'string') {
      say(`kept: branch ${branch}: gone on origin, but ${done ? `has commits after PR #${done.after}` : 'not merged'}`);
      continue;
    }
    if (!dry) inMain(['branch', '-D', branch]);
    say(`${would('deleted', 'would delete')}: branch ${branch} (gone on origin, ${done})`);
  }

  if (!lines.some((l) => /^(would )?(remove|delete|prune)d?:/.test(l))) say('nothing to remove: no worktree or branch is merged');
  if (!dry) inMain(['worktree', 'prune']);

  for (const { file, entry } of servingEntries(top)) {
    if (!entry) {
      say(`kept: ${relative(top, file)}: not a serving entry ({ "checkout": <path>, "pids": [<pid>, …] })`);
      continue;
    }
    const { checkout, pids, container } = entry;
    if (existsSync(resolve(top, checkout))) continue;
    const what = (list) => `PIDs ${list.join(', ')}${container ? ` in container ${container}` : ''}, which ${name(resolve(top, checkout))} served`;
    if (dry) {
      say(`would stop: ${what(pids)}, as its folder is gone`);
      continue;
    }
    processes.terminate(pids, container);
    const running = processes.alive(pids, container);
    if (running.length) {
      failed = true;
      say(`not stopped: ${what(running)}, still run after SIGTERM: stop them by hand`);
      continue;
    }
    rmSync(file);
    say(`stopped: ${what(pids)}, as its folder is gone`);
  }

  const onBranch = inMain(['symbolic-ref', '--short', 'HEAD']).trim();
  if (onBranch !== defaultBranch) say(`not fast-forwarded: the main checkout is on ${onBranch}, not ${defaultBranch}`);
  else if (inMain(['status', '--porcelain', '--untracked-files=no']).trim()) say(`not fast-forwarded: ${defaultBranch} has uncommitted changes in the main checkout`);
  else if (dry) say(`would fast-forward: ${defaultBranch} to ${base}`);
  else {
    try {
      inMain(['merge', '--ff-only', base]);
      say(`fast-forwarded: ${defaultBranch} to ${base}`);
    } catch (error) {
      say(`not fast-forwarded: ${why(error)}`);
    }
  }

  out(`clean-up${dry ? ' -n' : ''}: ${top}\n${lines.map((l) => `${l}\n`).join('')}`);
  return failed ? 1 : 0;
}

/** The serving registry's entries in the main checkout `top`, by file, each undefined when it isn't one. */
function servingEntries(top) {
  const folder = join(top, SERVING);
  if (!existsSync(folder)) return [];
  return readdirSync(folder).filter((f) => f.endsWith('.json')).sort().map((f) => {
    const file = join(folder, f);
    try {
      const entry = JSON.parse(readFileSync(file, 'utf8'));
      const valid = typeof entry.checkout === 'string' && Array.isArray(entry.pids) && entry.pids.every((p) => Number.isInteger(p) && p > 1)
        && (entry.container === undefined || typeof entry.container === 'string');
      return { file, entry: valid ? entry : undefined };
    } catch {
      return { file, entry: undefined };
    }
  });
}

/** Whether commit `a` is an ancestor of commit `b`; false when either isn't known here. */
function ancestorOf(git, a, b) {
  try {
    git(['merge-base', '--is-ancestor', a, b]);
    return true;
  } catch {
    return false;
  }
}
