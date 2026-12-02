// `gh`, GitHub's CLI, as the commands that read GitHub call it.

import { spawnSync } from 'node:child_process';

/**
 * `gh` through `exec` (spawnSync's shape) with `options`: a function from its arguments to its stdout, throwing
 * with what failed, and gh's stderr, when it can't run or exits non-zero.
 */
export const ghWith = (exec, options) => (args) => {
  const done = exec('gh', args, { encoding: 'utf8', ...options });
  if (done.error || done.status !== 0) {
    const why = done.stderr?.trim() || (done.error ? `gh is not available (${done.error.code})` : `exit ${done.status}`);
    throw Object.assign(new Error(`gh ${args.slice(0, 2).join(' ')} failed: ${why}`), { stderr: done.stderr ?? '' });
  }
  return done.stdout;
};

/** `gh` in `cwd`, with `env`. */
export const ghIn = (cwd, env) => ghWith(spawnSync, { cwd, env });
